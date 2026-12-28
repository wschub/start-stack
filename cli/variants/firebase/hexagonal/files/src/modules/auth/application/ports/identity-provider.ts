/**
 * Quién es el usuario lo decide un proveedor de identidad externo (Firebase). Este puerto es lo único
 * que la aplicación sabe de él: el RBAC (roles y permisos) sigue en la base de datos y es la
 * autoridad; los roles que viajan en el token son solo una pista para el front y otros servicios.
 */

/** Lo que el proveedor garantiza de un token ya verificado. */
export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  /** sign_in_provider del token: password, google.com, ... */
  provider: string;
  name: string | null;
}

/** Custom claims que se guardan en la cuenta del proveedor. Nunca permisos: solo nombres de rol. */
export interface RoleClaims {
  /** publicId (UUID) del usuario local, nunca el id interno. */
  userId: string;
  roles: readonly string[];
}

export interface AccessTokenVerifier {
  /** Verifica un ID token. Lanza IdentityProviderError si no sirve. */
  verifyIdToken(token: string): Promise<VerifiedIdentity>;
}

/** Un inicio de sesión comprobado, con la hora en que la persona se identificó. */
export interface VerifiedSignIn extends VerifiedIdentity {
  signedInAt: Date;
}

export interface SessionCookieVerifier {
  /**
   * Verifica una cookie de sesión y que siga vigente: siempre consulta al proveedor, porque la cookie dura días y
   * un cambio de contraseña o una cuenta inhabilitada deben notarse enseguida.
   */
  verifySessionCookie(cookie: string): Promise<VerifiedIdentity>;
}

export interface SessionCookies extends SessionCookieVerifier {
  /** Verifica un ID token, también que no esté revocado, y dice cuándo inició sesión la persona. */
  verifySignIn(idToken: string): Promise<VerifiedSignIn>;
  createSessionCookie(idToken: string, ttlSeconds: number): Promise<string>;
}

export interface CreatedIdentity {
  uid: string;
  provider: string;
}

export interface IdentityProvider extends AccessTokenVerifier, SessionCookies {
  /** Crea la cuenta. Sin contraseña, la cuenta nace sin forma de iniciar sesión hasta que haya un enlace de reset. */
  createUser(input: {
    email: string;
    password?: string | undefined;
    displayName?: string | undefined;
  }): Promise<CreatedIdentity>;
  /** Cuenta existente con ese email, o null. */
  findByEmail(email: string): Promise<CreatedIdentity | null>;
  deleteUser(uid: string): Promise<void>;
  setRoleClaims(uid: string, claims: RoleClaims): Promise<void>;
  /** Deshabilita o habilita el inicio de sesión de la cuenta. */
  setDisabled(uid: string, disabled: boolean): Promise<void>;
  /** Invalida los refresh tokens de la cuenta. */
  revokeSessions(uid: string): Promise<void>;
  generatePasswordResetLink(email: string): Promise<string>;
}

export type IdentityErrorReason =
  "token-expired" | "token-malformed" | "token-invalid" | "email-already-exists";

/** Fallo del proveedor que la aplicación entiende. Cualquier otro error es un fallo de infraestructura. */
export class IdentityProviderError extends Error {
  readonly reason: IdentityErrorReason;

  constructor(reason: IdentityErrorReason, options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "IdentityProviderError";
    this.reason = reason;
  }
}
