import {
  type AccessTokenVerifier,
  type CreatedIdentity,
  type IdentityProvider,
  IdentityProviderError,
  type RoleClaims,
  type VerifiedIdentity,
  type VerifiedSignIn,
} from "../../src/contexts/identity/application/ports/identity-provider.ts";

export interface FakeAccount {
  uid: string;
  email: string;
  provider: string;
  disabled: boolean;
  claims: RoleClaims | undefined;
  revocations: number;
}

/**
 * Proveedor de identidad en memoria que emite tokens. Un token es `access:<uid>` (el mismo formato que
 * usan las pruebas de `add module`); también existen `expired` y `malformed` para probar esos errores.
 * No necesita emulador ni red.
 */
export class FakeIdentityProvider implements IdentityProvider {
  readonly accounts = new Map<string, FakeAccount>();
  readonly deleted: string[] = [];
  failNext: Partial<
    Record<
      "createUser" | "setRoleClaims" | "setDisabled" | "revokeSessions" | "verifySessionCookie",
      Error
    >
  > = {};
  /** Cuándo inició sesión quien presenta un token. */
  signedInAt = new Date();
  /** Cookies emitidas: de quién son y cuántas revocaciones llevaba la cuenta al crearlas. */
  private readonly sessions = new Map<string, { uid: string; revocations: number }>();
  private sequence = 0;

  /** Registra una cuenta ya existente en el proveedor y devuelve su token. */
  addAccount(uid: string, email: string, provider = "password"): string {
    this.accounts.set(uid, {
      uid,
      email,
      provider,
      disabled: false,
      claims: undefined,
      revocations: 0,
    });
    return this.tokenFor(uid);
  }

  tokenFor(uid: string): string {
    return `access:${uid}`;
  }

  async verifyIdToken(token: string): Promise<VerifiedIdentity> {
    if (token === "expired") throw new IdentityProviderError("token-expired");
    if (token === "malformed") throw new IdentityProviderError("token-malformed");
    if (!token.startsWith("access:")) throw new IdentityProviderError("token-invalid");
    const uid = token.slice("access:".length);
    const account = this.accounts.get(uid);
    return {
      uid,
      email: account?.email ?? null,
      emailVerified: true,
      provider: account?.provider ?? "password",
      name: null,
    };
  }

  async verifySignIn(idToken: string): Promise<VerifiedSignIn> {
    return { ...(await this.verifyIdToken(idToken)), signedInAt: this.signedInAt };
  }

  async createSessionCookie(idToken: string, ttlSeconds: number): Promise<string> {
    const { uid } = await this.verifyIdToken(idToken);
    this.sequence += 1;
    const cookie = `session.${this.sequence}.${ttlSeconds}`;
    this.sessions.set(cookie, { uid, revocations: this.account(uid).revocations });
    return cookie;
  }

  /** Solo vale una cookie emitida aquí: un ID token no sirve como cookie. */
  async verifySessionCookie(cookie: string): Promise<VerifiedIdentity> {
    this.throwIfFailing("verifySessionCookie");
    if (cookie === "expired") throw new IdentityProviderError("token-expired");
    const session = this.sessions.get(cookie);
    const account = session && this.accounts.get(session.uid);
    if (!session || !account || account.disabled || account.revocations !== session.revocations) {
      throw new IdentityProviderError("token-invalid");
    }
    return this.verifyIdToken(this.tokenFor(session.uid));
  }

  async createUser(input: { email: string; password?: string }): Promise<CreatedIdentity> {
    this.throwIfFailing("createUser");
    const email = input.email.trim().toLowerCase();
    if ([...this.accounts.values()].some((account) => account.email === email)) {
      throw new IdentityProviderError("email-already-exists");
    }
    this.sequence += 1;
    const uid = `fake-uid-${this.sequence}`;
    this.addAccount(uid, email);
    return { uid, provider: "password" };
  }

  async findByEmail(email: string): Promise<CreatedIdentity | null> {
    const found = [...this.accounts.values()].find(
      (account) => account.email === email.trim().toLowerCase(),
    );
    return found ? { uid: found.uid, provider: found.provider } : null;
  }

  async deleteUser(uid: string): Promise<void> {
    this.accounts.delete(uid);
    this.deleted.push(uid);
  }

  async setRoleClaims(uid: string, claims: RoleClaims): Promise<void> {
    this.throwIfFailing("setRoleClaims");
    this.account(uid).claims = claims;
  }

  async setDisabled(uid: string, disabled: boolean): Promise<void> {
    this.throwIfFailing("setDisabled");
    this.account(uid).disabled = disabled;
  }

  async revokeSessions(uid: string): Promise<void> {
    this.throwIfFailing("revokeSessions");
    this.account(uid).revocations += 1;
  }

  async generatePasswordResetLink(email: string): Promise<string> {
    return `https://auth.example.test/reset?email=${encodeURIComponent(email)}`;
  }

  private account(uid: string): FakeAccount {
    const account = this.accounts.get(uid);
    if (!account) throw new Error(`fake identity provider: unknown uid ${uid}`);
    return account;
  }

  private throwIfFailing(operation: keyof FakeIdentityProvider["failNext"]): void {
    const error = this.failNext[operation];
    if (error) {
      delete this.failNext[operation];
      throw error;
    }
  }
}

/**
 * Misma forma que el helper de la variante jwt: `new FakeAccessTokenService()` y cabeceras
 * `Bearer access:<id>`. Aquí el id del token es el uid de Firebase del usuario.
 */
export class FakeAccessTokenService implements AccessTokenVerifier {
  async verifyIdToken(token: string): Promise<VerifiedIdentity> {
    return new FakeIdentityProvider().verifyIdToken(token);
  }
}
