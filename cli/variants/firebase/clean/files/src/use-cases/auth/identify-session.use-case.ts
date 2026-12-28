import type { UseCase } from "../use-case.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import { type PublicUser, toPublicUser } from "../users/public-user.ts";
import { findActiveUser } from "./active-user.ts";
import { toSessionError } from "./identity-errors.ts";
import type { SessionCookieVerifier } from "./ports/identity-provider.ts";

/** Lo mismo que `IdentifyUser`, a partir de una cookie de sesión en lugar de un ID token. */
export class IdentifySession implements UseCase<string, PublicUser> {
  private readonly sessions: SessionCookieVerifier;
  private readonly users: UserRepository;

  constructor(deps: { sessions: SessionCookieVerifier; users: UserRepository }) {
    this.sessions = deps.sessions;
    this.users = deps.users;
  }

  async execute(cookie: string): Promise<PublicUser> {
    try {
      const identity = await this.sessions.verifySessionCookie(cookie);
      return toPublicUser(await findActiveUser(this.users, identity.uid));
    } catch (error) {
      throw toSessionError(error);
    }
  }
}
