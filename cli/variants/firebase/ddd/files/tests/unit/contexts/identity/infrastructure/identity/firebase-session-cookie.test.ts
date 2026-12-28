import { deleteApp, initializeApp } from "firebase-admin/app";
import { type Auth, getAuth } from "firebase-admin/auth";
import { describe, expect, it } from "vitest";
import { IdentityProviderError } from "../../../../../../src/contexts/identity/application/ports/identity-provider.ts";
import { FirebaseIdentityProvider } from "../../../../../../src/contexts/identity/infrastructure/identity/firebase-identity-provider.ts";

const DECODED = {
  uid: "uid-1",
  email: "ana@example.com",
  email_verified: true,
  auth_time: 1_798_452_000,
  firebase: { sign_in_provider: "password" },
};

function sdkError(code: string, message = code): Error {
  return Object.assign(new Error(message), { code });
}

/** El adaptador sobre un SDK falso que anota las llamadas. */
function setup(overrides: Record<string, (...args: unknown[]) => unknown> = {}) {
  const calls: unknown[][] = [];
  const method = (name: string, result: unknown) =>
    [
      name,
      async (...args: unknown[]) => {
        calls.push([name, ...args]);
        return overrides[name] ? overrides[name](...args) : result;
      },
    ] as const;
  const auth = Object.fromEntries([
    method("verifyIdToken", DECODED),
    method("verifySessionCookie", DECODED),
    method("createSessionCookie", "la-cookie"),
  ]);
  // checkRevoked en false: es la opción del Bearer, y la cookie no debe depender de ella.
  const provider = new FirebaseIdentityProvider({
    auth: () => auth as unknown as Auth,
    checkRevoked: false,
  });
  return { provider, calls };
}

const failure = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("FirebaseIdentityProvider: cookie de sesión", () => {
  it("verifica la cookie consultando siempre la revocación", async () => {
    const { provider, calls } = setup();

    expect(await provider.verifySessionCookie("c")).toMatchObject({
      uid: "uid-1",
      email: "ana@example.com",
      emailVerified: true,
      provider: "password",
    });
    expect(calls).toEqual([["verifySessionCookie", "c", true]]);
  });

  it("comprueba el inicio de sesión con revocación y dice cuándo fue", async () => {
    const { provider, calls } = setup();

    const signIn = await provider.verifySignIn("t");

    expect(signIn.signedInAt).toEqual(new Date(DECODED.auth_time * 1000));
    expect(calls).toEqual([["verifyIdToken", "t", true]]);
  });

  it("pide la cookie con la duración en milisegundos", async () => {
    const { provider, calls } = setup();

    expect(await provider.createSessionCookie("t", 432_000)).toBe("la-cookie");
    expect(calls).toEqual([["createSessionCookie", "t", { expiresIn: 432_000_000 }]]);
  });

  it.each([
    ["auth/session-cookie-expired", "token-expired"],
    ["auth/session-cookie-revoked", "token-invalid"],
    ["auth/user-disabled", "token-invalid"],
    ["auth/user-not-found", "token-invalid"],
  ])("traduce %s a %s", async (code, reason) => {
    const { provider } = setup({
      verifySessionCookie: () => {
        throw sdkError(code);
      },
    });

    const error = await failure(provider.verifySessionCookie("c"));

    expect(error).toBeInstanceOf(IdentityProviderError);
    expect((error as IdentityProviderError).reason).toBe(reason);
  });

  it.each([
    ["auth/internal-error", "An internal error has occurred."],
    // El SDK da este mismo código a una cookie manipulada: solo el mensaje los distingue.
    ["auth/argument-error", "Error fetching public keys for Google certs: 503"],
    ["auth/argument-error", "Error while making request: getaddrinfo ENOTFOUND www.googleapis.com"],
  ])(
    "un fallo de infraestructura (%s: %s) no se toma por una cookie inválida",
    async (code, message) => {
      const { provider } = setup({
        verifySessionCookie: () => {
          throw sdkError(code, message);
        },
      });

      expect(await failure(provider.verifySessionCookie("c"))).not.toBeInstanceOf(
        IdentityProviderError,
      );
    },
  );

  // Con el SDK de verdad, que rechaza esto sin salir a la red: avisa si cambia el texto de sus errores.
  it("el SDK real rechaza como inválido lo que no es una cookie de sesión de este proyecto", async () => {
    const app = initializeApp({ projectId: "demo-test" }, "session-cookie-test");
    const provider = new FirebaseIdentityProvider({ auth: () => getAuth(app) });
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const jwt = (header: object, payload: object) => `${part(header)}.${part(payload)}.firma`;
    const signed = { alg: "RS256", kid: "k" };
    const idToken = { aud: "demo-test", iss: "https://securetoken.google.com/demo-test", sub: "u" };

    try {
      for (const cookie of [
        "no-es-un-jwt",
        jwt({ alg: "none" }, {}),
        jwt({ alg: "HS256", kid: "k" }, {}),
        jwt(signed, { aud: "otro-proyecto" }),
        jwt(signed, idToken),
      ]) {
        const error = await failure(provider.verifySessionCookie(cookie));
        expect(error).toBeInstanceOf(IdentityProviderError);
      }
    } finally {
      await deleteApp(app);
    }
  });
});
