import { AppError } from "../../entities/errors/app-error.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import type { UseCase } from "../use-case.ts";
import type { IdentityProvider } from "./ports/identity-provider.ts";

/**
 * Cierra la sesión de una persona en todos sus dispositivos. Es lo único que anula una cookie robada antes de que
 * caduque: cerrar sesión en un navegador solo borra la suya.
 */
export class EndAllSessions implements UseCase<string, void> {
  private readonly identity: Pick<IdentityProvider, "revokeSessions">;
  private readonly users: UserRepository;

  constructor(deps: { identity: Pick<IdentityProvider, "revokeSessions">; users: UserRepository }) {
    this.identity = deps.identity;
    this.users = deps.users;
  }

  async execute(userPublicId: string): Promise<void> {
    const user = await this.users.findByPublicId(userPublicId);
    if (!user) throw new AppError("unauthenticated");
    await this.identity.revokeSessions(user.firebaseUid);
  }
}
