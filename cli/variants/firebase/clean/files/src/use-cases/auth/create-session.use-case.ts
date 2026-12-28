import { AppError } from "../../entities/errors/app-error.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import type { UseCase } from "../use-case.ts";
import { toAuthError } from "./identity-errors.ts";
import { findActiveUser } from "./active-user.ts";
import type { SessionCookies } from "./ports/identity-provider.ts";

/** Más tarde, un ID token robado ya no sirve para abrir una sesión de días. */
export const RECENT_SIGN_IN_MS = 5 * 60_000;

export interface NewSession {
  cookie: string;
  expiresAt: Date;
}

/**
 * Cambia el ID token de quien acaba de iniciar sesión por una cookie de sesión del proveedor. Exige un usuario local
 * activo: sin él, la cookie no serviría para nada.
 */
export class CreateSession implements UseCase<string, NewSession> {
  private readonly sessions: SessionCookies;
  private readonly users: UserRepository;
  private readonly ttlSeconds: number;
  private readonly now: () => Date;

  constructor(deps: {
    sessions: SessionCookies;
    users: UserRepository;
    ttlSeconds: number;
    now?: () => Date;
  }) {
    this.sessions = deps.sessions;
    this.users = deps.users;
    this.ttlSeconds = deps.ttlSeconds;
    this.now = deps.now ?? (() => new Date());
  }

  async execute(idToken: string): Promise<NewSession> {
    try {
      return await this.open(idToken);
    } catch (error) {
      throw toAuthError(error);
    }
  }

  private async open(idToken: string): Promise<NewSession> {
    const signIn = await this.sessions.verifySignIn(idToken);
    const now = this.now().getTime();
    if (now - signIn.signedInAt.getTime() > RECENT_SIGN_IN_MS) {
      throw new AppError("unauthenticated", { code: "RECENT_SIGN_IN_REQUIRED" });
    }
    await findActiveUser(this.users, signIn.uid);
    return {
      cookie: await this.sessions.createSessionCookie(idToken, this.ttlSeconds),
      expiresAt: new Date(now + this.ttlSeconds * 1000),
    };
  }
}
