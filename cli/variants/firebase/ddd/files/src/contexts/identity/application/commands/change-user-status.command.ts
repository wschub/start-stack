import { AppError } from "../../../../shared/errors/app-error.ts";
import type { User, UserStatus } from "../../domain/aggregates/user.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import { assertActorIsSuperAdmin, isSuperAdmin } from "../../domain/services/super-admin-policy.ts";
import { type PublicUser, toPublicUser } from "../dtos/public-user.ts";

export interface ChangeUserStatusInput {
  /** Quién hace el cambio. */
  actorPublicId: string;
  userPublicId: string;
  status: UserStatus;
}

export class ChangeUserStatus {
  private readonly users: UserRepository;
  private readonly roles: RoleRepository;
  private readonly now: () => Date;
  private readonly reenableAccount: ((user: User) => Promise<void>) | undefined;

  constructor(deps: {
    users: UserRepository;
    roles: RoleRepository;
    now?: () => Date;
    /** Habilita en el proveedor de identidad una cuenta que la base ya da por activa. */
    reenableAccount?: (user: User) => Promise<void>;
  }) {
    this.users = deps.users;
    this.roles = deps.roles;
    this.now = deps.now ?? (() => new Date());
    this.reenableAccount = deps.reenableAccount;
  }

  async execute(input: ChangeUserStatusInput): Promise<PublicUser> {
    const user = await this.users.findByPublicId(input.userPublicId);
    if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
    if (user.status === input.status) {
      if (input.status === "ACTIVE") await this.repairAccess(input.actorPublicId, user);
      return toPublicUser(user);
    }

    // Nadie se desactiva a sí mismo: así quien administra nunca se queda fuera por error.
    if (input.status === "INACTIVE" && input.actorPublicId === user.publicId) {
      throw new AppError("conflict", { code: "CANNOT_DEACTIVATE_SELF" });
    }
    // Junto con la regla anterior, impide dejar fuera al último; si dos se desactivan a la vez, lo impide `users.update`.
    await this.assertCanChangeStatus(input.actorPublicId, user.publicId);

    const updated = input.status === "ACTIVE" ? user.activate(this.now) : user.deactivate(this.now);
    await this.users.update(updated);
    return toPublicUser(updated);
  }

  /** Solo un superadministrador activa o desactiva a otro. */
  private async assertCanChangeStatus(actorPublicId: string, userPublicId: string): Promise<void> {
    if (isSuperAdmin(await this.roles.findByUser(userPublicId))) {
      assertActorIsSuperAdmin(await this.roles.findByUser(actorPublicId));
    }
  }

  /**
   * La base ya dice ACTIVE, pero la cuenta de Firebase puede haber quedado deshabilitada (falló la
   * reactivación, o se hizo en la consola): pedir ACTIVE otra vez la habilita. Como devuelve el acceso, se
   * protege igual que activar, y nadie se rehabilita a sí mismo con un token que aún no ha caducado.
   */
  private async repairAccess(actorPublicId: string, user: User): Promise<void> {
    if (actorPublicId === user.publicId) return;
    await this.assertCanChangeStatus(actorPublicId, user.publicId);
    await this.reenableAccount?.(user);
  }
}
