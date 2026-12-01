import { AppError } from "../lib/errors/app-error.ts";
import type { ProfileChanges, UserStatus } from "../data/models/user.entity.ts";
import { buildPage, type ListQuery, type Page } from "../lib/pagination.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import type { IdentitySync } from "./identity-sync.service.ts";
import { type PublicUser, toPublicUser } from "./public-user.ts";
import type { RolesService } from "./roles.service.ts";

/** Un usuario del listado: sus datos públicos y los nombres de sus roles. */
export interface UserListEntry extends PublicUser {
  roles: string[];
}

export interface UsersServiceDeps {
  users: UserRepository;
  /** Para proteger a los superadministradores al cambiar estados. */
  roles: RolesService;
  /** Refleja el cambio de estado en la identidad externa, después de guardarlo. */
  accounts?: Pick<IdentitySync, "statusChanged">;
  now?: () => Date;
}

/** Usuarios: listado, consulta y activación o desactivación de cuentas. */
export function createUsersService(deps: UsersServiceDeps) {
  const now = deps.now ?? (() => new Date());

  return {
    async list(query: ListQuery): Promise<Page<UserListEntry>> {
      const { items, total } = await deps.users.list(query);
      return buildPage(
        items.map(({ user, roles }) => ({ ...toPublicUser(user), roles })),
        query,
        total,
      );
    },

    /** Edita el perfil (el suyo o, con permiso, el de otro). No toca correo, estado ni credenciales. */
    async updateProfile(input: {
      userPublicId: string;
      changes: ProfileChanges;
    }): Promise<PublicUser> {
      const user = await deps.users.findByPublicId(input.userPublicId);
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
      const updated = user.updateProfile(input.changes, now);
      await deps.users.update(updated);
      return toPublicUser(updated);
    },

    async get(publicId: string): Promise<PublicUser> {
      const user = await deps.users.findByPublicId(publicId);
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
      return toPublicUser(user);
    },

    /**
     * Cambia el estado de una cuenta. Nadie se desactiva a sí mismo, y solo un superadministrador
     * puede activar o desactivar a otro superadministrador: siempre queda uno activo.
     */
    async changeStatus(input: {
      actorPublicId: string;
      userPublicId: string;
      status: UserStatus;
    }): Promise<PublicUser> {
      const user = await deps.users.findByPublicId(input.userPublicId);
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
      if (user.status === input.status) return toPublicUser(user);

      if (input.status === "INACTIVE" && input.actorPublicId === user.publicId) {
        throw new AppError("conflict", { code: "CANNOT_DEACTIVATE_SELF" });
      }
      const target = await deps.roles.getUserAccess(user.publicId);
      if (target.isSuperAdmin) {
        const actor = await deps.roles.getUserAccess(input.actorPublicId);
        if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
      }

      const updated = input.status === "ACTIVE" ? user.activate(now) : user.deactivate(now);
      await deps.users.update(updated);
      await deps.accounts?.statusChanged(updated);
      return toPublicUser(updated);
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
