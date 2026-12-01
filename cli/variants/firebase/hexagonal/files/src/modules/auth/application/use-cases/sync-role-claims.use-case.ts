import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import type { IdentityProvider } from "../ports/identity-provider.ts";

const DEFAULT_CONCURRENCY = 5;

/**
 * Copia los roles de un usuario a los custom claims de su cuenta en el proveedor de identidad. Es solo
 * una pista para el front y otros servicios: la autoridad es la base de datos, así que un fallo aquí
 * se registra y nunca revierte el cambio que ya se confirmó.
 */
export class SyncRoleClaims {
  private readonly users: UserRepository;
  private readonly roles: RoleRepository;
  private readonly identity: IdentityProvider;
  private readonly onError: (error: unknown, userPublicId: string) => void;
  private readonly concurrency: number;

  constructor(deps: {
    users: UserRepository;
    roles: RoleRepository;
    identity: IdentityProvider;
    /** Qué hacer con un fallo (normalmente, escribirlo en el log). */
    onError: (error: unknown, userPublicId: string) => void;
    concurrency?: number;
  }) {
    this.users = deps.users;
    this.roles = deps.roles;
    this.identity = deps.identity;
    this.onError = deps.onError;
    this.concurrency = Math.max(1, deps.concurrency ?? DEFAULT_CONCURRENCY);
  }

  /** No lanza: un fallo se entrega a `onError`. */
  async syncUser(userPublicId: string): Promise<void> {
    try {
      const user = await this.users.findByPublicId(userPublicId);
      if (!user) return;
      const roles = await this.roles.findByUser(user.publicId);
      await this.identity.setRoleClaims(user.firebaseUid, {
        userId: user.publicId,
        roles: roles.map((role) => role.name),
      });
    } catch (error) {
      this.onError(error, userPublicId);
    }
  }

  /** Sincroniza a varios usuarios con concurrencia limitada; el fallo de uno no detiene a los demás. */
  async syncUsers(userPublicIds: readonly string[]): Promise<void> {
    const pending = [...userPublicIds];
    const worker = async (): Promise<void> => {
      for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
        await this.syncUser(id);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, pending.length) }, worker));
  }
}
