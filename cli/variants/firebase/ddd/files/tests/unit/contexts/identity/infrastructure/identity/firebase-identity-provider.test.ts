import { describe, expect, it } from "vitest";
import { IdentityProviderError } from "../../../../../../src/contexts/identity/application/ports/identity-provider.ts";
import {
  checkDefaultCredentials,
  createFirebaseAuth,
  FirebaseCredentialsError,
  FirebaseIdentityProvider,
  normalizePrivateKey,
} from "../../../../../../src/contexts/identity/infrastructure/identity/firebase-identity-provider.ts";

class SdkError extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

function fakeAuth(overrides: Record<string, unknown> = {}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const record =
    (method: string, result: unknown = undefined) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return result;
    };
  const auth = {
    verifyIdToken: record("verifyIdToken", {
      uid: "uid-1",
      email: "ana@example.com",
      email_verified: true,
      name: "Ana",
      firebase: { sign_in_provider: "google.com" },
    }),
    createUser: record("createUser", { uid: "uid-new" }),
    getUserByEmail: record("getUserByEmail", {
      uid: "uid-old",
      providerData: [{ providerId: "google.com" }],
    }),
    deleteUser: record("deleteUser"),
    setCustomUserClaims: record("setCustomUserClaims"),
    updateUser: record("updateUser"),
    revokeRefreshTokens: record("revokeRefreshTokens"),
    generatePasswordResetLink: record("generatePasswordResetLink", "https://reset.example/x"),
    ...overrides,
  };
  return { auth, calls };
}

const provider = (auth: object, options: { checkRevoked?: boolean } = {}) =>
  new FirebaseIdentityProvider({
    auth: () => auth as never,
    checkRevoked: options.checkRevoked ?? false,
  });

/** Un token bien formado: su cabecera y su contenido son `{}`. */
const READABLE = "e30.e30.firma";

describe("FirebaseIdentityProvider", () => {
  describe("verifyIdToken", () => {
    it("devuelve uid, email, proveedor y nombre del token", async () => {
      const { auth } = fakeAuth();

      expect(await provider(auth).verifyIdToken("t")).toEqual({
        uid: "uid-1",
        email: "ana@example.com",
        emailVerified: true,
        provider: "google.com",
        name: "Ana",
      });
    });

    it("sin sign_in_provider usa 'unknown' y sin email devuelve null", async () => {
      const { auth } = fakeAuth({ verifyIdToken: async () => ({ uid: "u", firebase: {} }) });

      expect(await provider(auth).verifyIdToken("t")).toMatchObject({
        provider: "unknown",
        email: null,
        emailVerified: false,
      });
    });

    it("comprueba la revocación solo si se pide", async () => {
      const off = fakeAuth();
      const on = fakeAuth();

      await provider(off.auth, { checkRevoked: false }).verifyIdToken("t");
      await provider(on.auth, { checkRevoked: true }).verifyIdToken("t");

      expect(off.calls[0]?.args).toEqual(["t", false]);
      expect(on.calls[0]?.args).toEqual(["t", true]);
    });

    it.each([
      ["auth/id-token-expired", "token-expired"],
      ["auth/invalid-id-token", "token-invalid"],
      ["auth/id-token-revoked", "token-invalid"],
      ["auth/user-disabled", "token-invalid"],
      ["auth/user-not-found", "token-invalid"],
    ])("traduce %s a %s", async (code, reason) => {
      const { auth } = fakeAuth({
        verifyIdToken: async () => {
          throw new SdkError(code);
        },
      });

      const error = await provider(auth)
        .verifyIdToken("t")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(IdentityProviderError);
      expect((error as IdentityProviderError).reason).toBe(reason);
    });

    // El SDK usa este código para un token mal formado y para un fallo al pedir los certificados de Google.
    it.each([
      ["Decoding Firebase ID token failed.", true],
      ["Firebase ID token has invalid signature.", true],
      ["Error while making request: connect ECONNREFUSED", false],
      ["Error fetching public keys for Google certs: 503", false],
    ])("auth/argument-error con «%s»: ¿culpa del token? %s", async (message, malformed) => {
      const { auth } = fakeAuth({
        verifyIdToken: async () => {
          throw new SdkError("auth/argument-error", message);
        },
      });

      const error = await provider(auth)
        .verifyIdToken("t")
        .catch((caught: unknown) => caught);

      expect(error instanceof IdentityProviderError).toBe(malformed);
    });

    it.each(["auth/internal-error", "app/network-error"])(
      "un fallo de infraestructura (%s) no se convierte en error de token",
      async (code) => {
        const { auth } = fakeAuth({
          verifyIdToken: async () => {
            throw new SdkError(code);
          },
        });

        const error = await provider(auth)
          .verifyIdToken("t")
          .catch((caught: unknown) => caught);

        expect(error).not.toBeInstanceOf(IdentityProviderError);
        expect((error as SdkError).code).toBe(code);
      },
    );

    it("un error que no es del SDK tampoco se convierte en error de token", async () => {
      const { auth } = fakeAuth({
        verifyIdToken: async () => {
          throw new Error("ECONNRESET");
        },
      });

      await expect(provider(auth).verifyIdToken(READABLE)).rejects.not.toBeInstanceOf(
        IdentityProviderError,
      );
    });
  });

  describe("cuentas", () => {
    it("createUser crea la cuenta con proveedor password", async () => {
      const { auth, calls } = fakeAuth();

      const created = await provider(auth).createUser({
        email: "a@example.com",
        password: "clave-larga-123",
        displayName: "Ana",
      });

      expect(created).toEqual({ uid: "uid-new", provider: "password" });
      expect(calls[0]?.args[0]).toMatchObject({
        email: "a@example.com",
        password: "clave-larga-123",
        displayName: "Ana",
      });
    });

    it("createUser sin contraseña no manda el campo", async () => {
      const { auth, calls } = fakeAuth();

      await provider(auth).createUser({ email: "a@example.com" });

      expect(calls[0]?.args[0]).not.toHaveProperty("password");
    });

    it("createUser traduce email-already-exists", async () => {
      const { auth } = fakeAuth({
        createUser: async () => {
          throw new SdkError("auth/email-already-exists");
        },
      });

      const error = await provider(auth)
        .createUser({ email: "a@example.com" })
        .catch((caught: unknown) => caught);

      expect((error as IdentityProviderError).reason).toBe("email-already-exists");
    });

    it("findByEmail devuelve uid y proveedor, o null si no existe", async () => {
      const found = fakeAuth();
      const missing = fakeAuth({
        getUserByEmail: async () => {
          throw new SdkError("auth/user-not-found");
        },
      });

      expect(await provider(found.auth).findByEmail("a@example.com")).toEqual({
        uid: "uid-old",
        provider: "google.com",
      });
      expect(await provider(missing.auth).findByEmail("a@example.com")).toBeNull();
    });

    it("deleteUser, setDisabled, revokeSessions y el enlace llaman al SDK", async () => {
      const { auth, calls } = fakeAuth();
      const identity = provider(auth);

      await identity.deleteUser("u1");
      await identity.setDisabled("u1", true);
      await identity.revokeSessions("u1");
      const link = await identity.generatePasswordResetLink("a@example.com");

      expect(link).toBe("https://reset.example/x");
      expect(calls.map((call) => [call.method, ...call.args])).toEqual([
        ["deleteUser", "u1"],
        ["updateUser", "u1", { disabled: true }],
        ["revokeRefreshTokens", "u1"],
        ["generatePasswordResetLink", "a@example.com"],
      ]);
    });

    it("setRoleClaims guarda solo userId y roles", async () => {
      const { auth, calls } = fakeAuth();

      await provider(auth).setRoleClaims("u1", { userId: "pub-1", roles: ["Soporte"] });

      expect(calls[0]).toEqual({
        method: "setCustomUserClaims",
        args: ["u1", { userId: "pub-1", roles: ["Soporte"] }],
      });
    });
  });
});

describe("normalizePrivateKey", () => {
  it("convierte los \\n escritos como texto en saltos de línea", () => {
    expect(normalizePrivateKey("-----BEGIN-----\\nabc\\n-----END-----")).toBe(
      "-----BEGIN-----\nabc\n-----END-----",
    );
  });

  it("deja intacta una clave que ya tiene saltos de línea", () => {
    expect(normalizePrivateKey("a\nb")).toBe("a\nb");
  });
});

describe("createFirebaseAuth", () => {
  function fakeSdk(existingApps = 0) {
    const events: string[] = [];
    return {
      events,
      sdk: {
        getApps: () => Array.from({ length: existingApps }, () => ({})),
        initializeApp: (options: unknown) => {
          events.push(`init:${JSON.stringify(options)}`);
          return {};
        },
        cert: (account: unknown) => ({ cert: account }),
        applicationDefault: () => ({ default: true }),
        getAuth: () => {
          events.push("getAuth");
          return {} as never;
        },
      },
    };
  }
  const logs: { level: string; message: string }[] = [];
  const logger = {
    info: (_: unknown, message: string) => logs.push({ level: "info", message }),
  } as never;

  it("no inicializa nada hasta que se pide la autenticación (inicialización diferida)", () => {
    const { sdk, events } = fakeSdk();

    createFirebaseAuth({ useDefaultCredentials: true, projectId: "p" }, logger, sdk);

    expect(events).toEqual([]);
  });

  it("con clave privada usa el certificado, con los \\n normalizados", () => {
    const { sdk, events } = fakeSdk();

    createFirebaseAuth(
      { projectId: "p", clientEmail: "c@p.iam", privateKey: "k\\nk" },
      logger,
      sdk,
    )();

    expect(events[0]).toBe(
      `init:${JSON.stringify({ credential: { cert: { projectId: "p", clientEmail: "c@p.iam", privateKey: "k\nk" } } })}`,
    );
  });

  it("con useDefaultCredentials usa las credenciales por defecto de Google, aunque haya clave", () => {
    const { sdk, events } = fakeSdk();

    createFirebaseAuth(
      { useDefaultCredentials: true, projectId: "p", privateKey: "k" },
      logger,
      sdk,
    )();

    expect(events[0]).toBe(
      `init:${JSON.stringify({ credential: { default: true }, projectId: "p" })}`,
    );
  });

  it("inicializa una sola vez aunque se pida muchas", () => {
    const { sdk, events } = fakeSdk();
    const auth = createFirebaseAuth({ useDefaultCredentials: true, projectId: "p" }, logger, sdk);

    auth();
    auth();

    expect(events.filter((event) => event.startsWith("init:"))).toHaveLength(1);
  });

  it("reutiliza la app si el SDK ya tiene una", () => {
    const { sdk, events } = fakeSdk(1);

    createFirebaseAuth({ useDefaultCredentials: true, projectId: "p" }, logger, sdk)();

    expect(events.filter((event) => event.startsWith("init:"))).toEqual([]);
  });

  it("registra con el log (no con console) qué credenciales usa, sin imprimir secretos", () => {
    const { sdk } = fakeSdk();
    logs.length = 0;

    createFirebaseAuth({ projectId: "p", clientEmail: "c", privateKey: "SECRETO" }, logger, sdk)();

    expect(logs).toHaveLength(1);
    expect(logs[0]?.message).not.toContain("SECRETO");
  });
});

describe("checkDefaultCredentials", () => {
  const sdkWith = (credential: Record<string, unknown>) => ({
    applicationDefault: () => credential,
  });
  const withToken = { getAccessToken: async () => ({ access_token: "t" }) };

  async function failureOf(promise: Promise<void>): Promise<Error> {
    try {
      await promise;
    } catch (error) {
      if (error instanceof FirebaseCredentialsError) return error;
      throw error;
    }
    throw new Error("no falló");
  }

  it("pasa si hay token y el ID del proyecto está configurado", async () => {
    await expect(
      checkDefaultCredentials({ projectId: "p" }, sdkWith(withToken)),
    ).resolves.toBeUndefined();
  });

  it("pasa si el ID del proyecto lo dan las propias credenciales", async () => {
    const credential = { ...withToken, getProjectId: async () => "del-entorno" };

    await expect(checkDefaultCredentials({}, sdkWith(credential))).resolves.toBeUndefined();
  });

  it("sin credenciales de entorno explica qué hacer y no repite el error del SDK", async () => {
    const credential = {
      getAccessToken: async () => {
        throw new Error("detalle-interno");
      },
    };

    const error = await failureOf(checkDefaultCredentials({ projectId: "p" }, sdkWith(credential)));

    for (const hint of [
      "FIREBASE_USE_DEFAULT_CREDENTIALS",
      "gcloud auth application-default login",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "Cloud Run",
    ]) {
      expect(error.message).toContain(hint);
    }
    expect(error.message).not.toContain("detalle-interno");
  });

  it("no se queda esperando si las credenciales no responden", async () => {
    const credential = { getAccessToken: () => new Promise(() => {}) };

    const error = await failureOf(
      checkDefaultCredentials({ projectId: "p" }, sdkWith(credential), 20),
    );

    expect(error.message).toContain("gcloud auth application-default login");
  });

  it.each([
    ["no lo conocen", { ...withToken, getProjectId: async () => undefined }],
    [
      "fallan al buscarlo",
      {
        ...withToken,
        getProjectId: async () => {
          throw new Error("sin proyecto");
        },
      },
    ],
  ])(
    "sin ID de proyecto y si las credenciales %s, pide FIREBASE_PROJECT_ID",
    async (_, credential) => {
      const error = await failureOf(checkDefaultCredentials({}, sdkWith(credential)));

      expect(error.message).toContain("FIREBASE_PROJECT_ID");
    },
  );
});
