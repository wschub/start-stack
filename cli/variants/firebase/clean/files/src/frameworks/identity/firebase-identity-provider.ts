import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { type Auth, getAuth } from "firebase-admin/auth";
import type { Logger } from "pino";
import {
  type CreatedIdentity,
  type IdentityProvider,
  IdentityProviderError,
  type RoleClaims,
  type VerifiedIdentity,
} from "../../use-cases/auth/ports/identity-provider.ts";

export interface FirebaseConfig {
  projectId?: string | undefined;
  clientEmail?: string | undefined;
  privateKey?: string | undefined;
}

/** Lo único que se usa del SDK; los tests pasan uno falso. */
export interface FirebaseSdk {
  getApps: () => unknown[];
  initializeApp: (options: { credential: unknown; projectId?: string }) => unknown;
  cert: (account: { projectId?: string; clientEmail?: string; privateKey: string }) => unknown;
  applicationDefault: () => unknown;
  getAuth: () => Auth;
}

const defaultSdk: FirebaseSdk = {
  getApps,
  initializeApp: (options) => initializeApp(options as Parameters<typeof initializeApp>[0]),
  cert: (account) => cert(account),
  applicationDefault: () => applicationDefault(),
  getAuth: () => getAuth(),
};

/** Las variables de entorno guardan la clave con "\n" escritos como texto. */
export function normalizePrivateKey(key: string): string {
  return key.replaceAll("\\n", "\n");
}

/**
 * Devuelve una función que entrega el cliente de autenticación y lo inicializa en la primera llamada,
 * no al importar el módulo: así arrancar la API o las pruebas no exige credenciales. Con clave privada
 * usa ese certificado; sin ella, las credenciales por defecto de Google (Workload Identity, gcloud).
 */
export function createFirebaseAuth(
  config: FirebaseConfig,
  logger: Logger,
  sdk: FirebaseSdk = defaultSdk,
): () => Auth {
  let auth: Auth | undefined;
  return () => {
    if (auth) return auth;
    if (sdk.getApps().length === 0) {
      if (config.privateKey) {
        sdk.initializeApp({
          credential: sdk.cert({
            projectId: config.projectId,
            clientEmail: config.clientEmail,
            privateKey: normalizePrivateKey(config.privateKey),
          }),
        });
        logger.info({ projectId: config.projectId }, "Firebase initialised with a service account");
      } else {
        sdk.initializeApp({
          credential: sdk.applicationDefault(),
          ...(config.projectId ? { projectId: config.projectId } : {}),
        });
        logger.info(
          { projectId: config.projectId },
          "Firebase initialised with Google default credentials",
        );
      }
    }
    auth = sdk.getAuth();
    return auth;
  };
}

function codeOf(error: unknown): string | undefined {
  const code: unknown = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

export class FirebaseIdentityProvider implements IdentityProvider {
  private readonly auth: () => Auth;
  private readonly checkRevoked: boolean;

  constructor(deps: { auth: () => Auth; checkRevoked?: boolean }) {
    this.auth = deps.auth;
    this.checkRevoked = deps.checkRevoked ?? false;
  }

  async verifyIdToken(token: string): Promise<VerifiedIdentity> {
    try {
      const decoded = await this.auth().verifyIdToken(token, this.checkRevoked);
      return {
        uid: decoded.uid,
        email: decoded.email ?? null,
        emailVerified: decoded.email_verified ?? false,
        provider: decoded.firebase.sign_in_provider || "unknown",
        name: typeof decoded.name === "string" ? decoded.name : null,
      };
    } catch (error) {
      throw translateTokenError(error);
    }
  }

  async createUser(input: {
    email: string;
    password?: string | undefined;
    displayName?: string | undefined;
  }): Promise<CreatedIdentity> {
    try {
      const record = await this.auth().createUser({
        email: input.email,
        ...(input.password === undefined ? {} : { password: input.password }),
        ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
      });
      return { uid: record.uid, provider: "password" };
    } catch (error) {
      if (codeOf(error) === "auth/email-already-exists") {
        throw new IdentityProviderError("email-already-exists", { cause: error });
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<CreatedIdentity | null> {
    try {
      const record = await this.auth().getUserByEmail(email);
      return { uid: record.uid, provider: record.providerData[0]?.providerId ?? "password" };
    } catch (error) {
      if (codeOf(error) === "auth/user-not-found") return null;
      throw error;
    }
  }

  async deleteUser(uid: string): Promise<void> {
    await this.auth().deleteUser(uid);
  }

  async setRoleClaims(uid: string, claims: RoleClaims): Promise<void> {
    // Sustituye todos los custom claims de la cuenta: aquí solo viven estos dos.
    await this.auth().setCustomUserClaims(uid, { userId: claims.userId, roles: [...claims.roles] });
  }

  async setDisabled(uid: string, disabled: boolean): Promise<void> {
    await this.auth().updateUser(uid, { disabled });
  }

  async revokeSessions(uid: string): Promise<void> {
    await this.auth().revokeRefreshTokens(uid);
  }

  async generatePasswordResetLink(email: string): Promise<string> {
    return this.auth().generatePasswordResetLink(email);
  }
}

/** Códigos del SDK que significan "el token no sirve"; el resto es un fallo de infraestructura. */
function translateTokenError(error: unknown): unknown {
  switch (codeOf(error)) {
    case "auth/id-token-expired":
      return new IdentityProviderError("token-expired", { cause: error });
    case "auth/argument-error":
      return new IdentityProviderError("token-malformed", { cause: error });
    case "auth/invalid-id-token":
    case "auth/id-token-revoked":
    case "auth/user-disabled":
      return new IdentityProviderError("token-invalid", { cause: error });
    default:
      return error;
  }
}
