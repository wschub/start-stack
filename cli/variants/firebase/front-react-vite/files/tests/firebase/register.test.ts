import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createServices } from "@/app/services";
import { createFirebaseAuthProvider } from "@/features/auth/adapters/firebase-auth-provider";
import { API } from "../msw/backend";
import { server } from "../setup";
import { fakeSdk } from "./fake-sdk";

const ACCOUNT = {
  email: "ana@example.com",
  password: "una-clave-bastante-larga",
  firstName: "Ana",
  lastName: "Gómez",
  locale: "es",
};

const authOf = (fake: ReturnType<typeof fakeSdk>) =>
  createServices({
    baseUrl: API,
    createAuth: (options) => createFirebaseAuthProvider(fake.sdk, options),
  }).auth;

const problem = (status: number, code: string) => HttpResponse.json({ status, code }, { status });

/** `/auth/register` de la API con Firebase: contesta por turnos y apunta lo que recibe. */
function registerAnswers(...answers: (() => Response)[]) {
  const calls: { token: string | null; body: unknown }[] = [];
  server.use(
    http.post(`${API}/auth/register`, async ({ request }) => {
      calls.push({ token: request.headers.get("authorization"), body: await request.json() });
      return (answers[calls.length - 1] ?? answers.at(-1))!();
    }),
  );
  return calls;
}
const created = () => HttpResponse.json({ user: {} }, { status: 201 });

describe("registro con Firebase", () => {
  it("crea la cuenta, la da de alta en la API sin correo ni contraseña y no deja sesión", async () => {
    const calls = registerAnswers(created);
    const fake = fakeSdk();

    await authOf(fake).register(ACCOUNT);

    expect(fake.state.created).toEqual([ACCOUNT.email]);
    expect(calls).toEqual([
      {
        token: `Bearer ${ACCOUNT.email}-1`,
        body: { firstName: "Ana", lastName: "Gómez", locale: "es" },
      },
    ]);
    await expect(fake.sdk.currentUser()).resolves.toBeNull();
  });

  it("sin verificar, conserva la cuenta y la sesión de Firebase para poder reenviar el correo", async () => {
    registerAnswers(() => problem(403, "EMAIL_NOT_VERIFIED"));
    const fake = fakeSdk();
    const auth = authOf(fake);

    await expect(auth.register(ACCOUNT)).rejects.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    await auth.requestEmailVerification();

    expect(fake.state.verificationEmails).toBe(1);
    expect(fake.state.signOuts).toBe(0);
  });

  it("repetir un registro a medias entra con la contraseña y lo completa", async () => {
    const calls = registerAnswers(() => problem(500, "INTERNAL_ERROR"), created);
    const fake = fakeSdk();
    const auth = authOf(fake);

    await expect(auth.register(ACCOUNT)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(fake.state.signOuts).toBe(1);
    await auth.register(ACCOUNT);

    expect(fake.state.created).toEqual([ACCOUNT.email]);
    expect(fake.state.signIns).toEqual([ACCOUNT.email]);
    expect(calls).toHaveLength(2);
  });

  it.each(["auth/invalid-credential", "auth/wrong-password", "auth/user-disabled"])(
    "si el correo es de otra cuenta (%s), dice que ya existe y no llama a la API",
    async (signInError) => {
      const calls = registerAnswers(created);
      const fake = fakeSdk({ createError: "auth/email-already-in-use", signInError });

      await expect(authOf(fake).register(ACCOUNT)).rejects.toMatchObject({
        status: 409,
        code: "EMAIL_ALREADY_EXISTS",
      });
      expect(calls).toEqual([]);
    },
  );

  it("demasiados intentos al retomar no se confunde con un correo ocupado", async () => {
    const fake = fakeSdk({
      createError: "auth/email-already-in-use",
      signInError: "auth/too-many-requests",
    });

    await expect(authOf(fake).register(ACCOUNT)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });

  it("una cuenta ya dada de alta en la API también es un correo ocupado", async () => {
    registerAnswers(() => problem(409, "IDENTITY_ALREADY_REGISTERED"));

    await expect(authOf(fakeSdk()).register(ACCOUNT)).rejects.toMatchObject({
      code: "EMAIL_ALREADY_EXISTS",
    });
  });

  it("con el registro cerrado, la cuenta de Firebase no abre sesión", async () => {
    registerAnswers(() => problem(404, "REGISTRATION_DISABLED"));
    const fake = fakeSdk();

    await expect(authOf(fake).register(ACCOUNT)).rejects.toMatchObject({
      code: "REGISTRATION_DISABLED",
    });
    await expect(fake.sdk.currentUser()).resolves.toBeNull();
  });

  it("una contraseña que rechaza la política de Firebase se dice como tal", async () => {
    const fake = fakeSdk({ createError: "auth/password-does-not-meet-requirements" });

    await expect(authOf(fake).register(ACCOUNT)).rejects.toMatchObject({ code: "PASSWORD_POLICY" });
  });
});

describe("recuperar la contraseña con Firebase", () => {
  it("la envía Firebase, aunque la API no la admita", async () => {
    const fake = fakeSdk();
    const auth = authOf(fake);

    await auth.requestPasswordReset({ email: ACCOUNT.email, method: "link" });

    expect(auth.capabilities).toEqual({
      resetByCode: false,
      resetsPasswordItself: true,
      adminSetsPassword: false,
    });
    expect(fake.state.resetEmails).toEqual([ACCOUNT.email]);
  });

  it("responde igual si la cuenta no existe (sin protección contra enumeración en Firebase)", async () => {
    const auth = authOf(fakeSdk({ emailError: "auth/user-not-found" }));

    await expect(
      auth.requestPasswordReset({ email: ACCOUNT.email, method: "link" }),
    ).resolves.toBeUndefined();
  });

  it.each([
    ["auth/too-many-requests", "TOO_MANY_REQUESTS"],
    ["auth/network-request-failed", "NETWORK_ERROR"],
  ])("un fallo de verdad sí se dice (%s)", async (emailError, code) => {
    const auth = authOf(fakeSdk({ emailError }));

    await expect(
      auth.requestPasswordReset({ email: ACCOUNT.email, method: "link" }),
    ).rejects.toMatchObject({ code });
  });
});
