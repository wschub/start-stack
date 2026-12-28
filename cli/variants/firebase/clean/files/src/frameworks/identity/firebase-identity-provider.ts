import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { type Auth, type DecodedIdToken, getAuth } from "firebase-admin/auth";
import type { Logger } from "pino";
import {
  type CreatedIdentity,
  type IdentityProvider,
  IdentityProviderError,
  type RoleClaims,
  type VerifiedIdentity,
  type VerifiedSignIn,
} from "../../use-cases/auth/ports/identity-provider.ts";

export interface FirebaseConfig {
  /** Usar las credenciales del entorno (gcloud, Cloud Run) en lugar de una cuenta de servicio. */
  useDefaultCredentials?: boolean | undefined;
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

/** Lo que se usa de las credenciales del entorno al comprobarlas. */
interface DefaultCredential {
  getAccessToken: () => Promise<unknown>;
  getProjectId?: () => Promise<string | null | undefined>;
}

export class FirebaseCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirebaseCredentialsError";
  }
}

const NO_DEFAULT_CREDENTIALS =
  "FIREBASE_USE_DEFAULT_CREDENTIALS=true, but Google's environment credentials could not be obtained. " +
  "Locally, run: gcloud auth application-default login (or point GOOGLE_APPLICATION_CREDENTIALS to a valid file). " +
  "On Cloud Run or GCP, attach a service account to the service. " +
  "Or set FIREBASE_USE_DEFAULT_CREDENTIALS=false and fill in the FIREBASE_* variables";

const NO_PROJECT_ID =
  "FIREBASE_USE_DEFAULT_CREDENTIALS=true, but the environment credentials do not say which Firebase project to use. " +
  "Set FIREBASE_PROJECT_ID";

async function within<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), milliseconds);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Con las credenciales del entorno no hay nada que validar en .env: se comprueba al arrancar que entregan un
 * token y que se sabe el proyecto, para no descubrirlo con un 500 en la primera petición.
 */
export async function checkDefaultCredentials(
  config: Pick<FirebaseConfig, "projectId">,
  sdk: Pick<FirebaseSdk, "applicationDefault"> = defaultSdk,
  timeoutMs = 10_000,
): Promise<void> {
  let credential: DefaultCredential;
  try {
    credential = sdk.applicationDefault() as DefaultCredential;
    await within(credential.getAccessToken(), timeoutMs);
  } catch {
    throw new FirebaseCredentialsError(NO_DEFAULT_CREDENTIALS);
  }
  if (config.projectId) return;
  const projectId = await within(Promise.resolve(credential.getProjectId?.()), timeoutMs).catch(
    () => undefined,
  );
  if (!projectId) throw new FirebaseCredentialsError(NO_PROJECT_ID);
}

/**
 * Devuelve una función que entrega el cliente de autenticación y lo inicializa en la primera llamada,
 * no al importar el módulo: así las pruebas no exigen credenciales. Usa la cuenta de servicio de las
 * variables FIREBASE_* o, con `useDefaultCredentials`, las credenciales del entorno.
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
      if (config.useDefaultCredentials) {
        sdk.initializeApp({
          credential: sdk.applicationDefault(),
          ...(config.projectId ? { projectId: config.projectId } : {}),
        });
        logger.info(
          { projectId: config.projectId },
          "Firebase initialised with Google default credentials",
        );
      } else {
        sdk.initializeApp({
          credential: sdk.cert({
            projectId: config.projectId,
            clientEmail: config.clientEmail,
            privateKey: normalizePrivateKey(config.privateKey ?? ""),
          }),
        });
        logger.info({ projectId: config.projectId }, "Firebase initialised with a service account");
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
      return toIdentity(await this.auth().verifyIdToken(token, this.checkRevoked));
    } catch (error) {
      throw translateTokenError(error, token);
    }
  }

  async verifySignIn(idToken: string): Promise<VerifiedSignIn> {
    try {
      const decoded = await this.auth().verifyIdToken(idToken, true);
      return { ...toIdentity(decoded), signedInAt: new Date(decoded.auth_time * 1000) };
    } catch (error) {
      throw translateTokenError(error, idToken);
    }
  }

  async createSessionCookie(idToken: string, ttlSeconds: number): Promise<string> {
    try {
      return await this.auth().createSessionCookie(idToken, { expiresIn: ttlSeconds * 1000 });
    } catch (error) {
      throw translateTokenError(error, idToken);
    }
  }

  async verifySessionCookie(cookie: string): Promise<VerifiedIdentity> {
    try {
      return toIdentity(await this.auth().verifySessionCookie(cookie, true));
    } catch (error) {
      throw translateTokenError(error, cookie);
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

function toIdentity(decoded: DecodedIdToken): VerifiedIdentity {
  return {
    uid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: decoded.email_verified ?? false,
    provider: decoded.firebase.sign_in_provider || "unknown",
    name: typeof decoded.name === "string" ? decoded.name : null,
  };
}

/**
 * Los fallos del SDK que significan "este token (o cookie) no sirve"; una cuenta borrada es uno de ellos. Cualquier otro
 * es un fallo de infraestructura y sale tal cual: tomarlo por un token inválido cerraría sesiones buenas.
 */
function translateTokenError(error: unknown, token: string): unknown {
  switch (codeOf(error)) {
    case "auth/id-token-expired":
    case "auth/session-cookie-expired":
      return new IdentityProviderError("token-expired", { cause: error });
    case "auth/invalid-id-token":
    case "auth/id-token-revoked":
    case "auth/session-cookie-revoked":
    case "auth/user-disabled":
    case "auth/user-not-found":
      return new IdentityProviderError("token-invalid", { cause: error });
    case "auth/argument-error":
      return isAboutTheToken(error)
        ? new IdentityProviderError("token-malformed", { cause: error })
        : error;
    case undefined:
      // Con un token cortado, el SDK deja escapar el error de JSON.parse, sin código propio.
      // No se guarda como causa: su mensaje cita un trozo del contenido del token.
      return isReadable(token) ? error : new IdentityProviderError("token-malformed");
    default:
      return error;
  }
}

/** El SDK usa `argument-error` también cuando no logra descargar los certificados de Google: solo cambia el mensaje. */
function isAboutTheToken(error: unknown): boolean {
  return (
    error instanceof Error && /Firebase (session cookie|ID token)|verify\w+\(\)/.test(error.message)
  );
}

/** Si la cabecera y el contenido de un JWT son objetos JSON. No dice nada de su firma. */
function isReadable(token: string): boolean {
  const parts = token.split(".");
  return parts.length === 3 && parts.slice(0, 2).every(isJsonObject);
}

function isJsonObject(part: string): boolean {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString());
    return typeof value === "object" && value !== null;
  } catch {
    return false;
  }
}
