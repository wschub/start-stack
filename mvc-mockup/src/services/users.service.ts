import { AppError } from "../lib/errors/app-error.ts";
import { type ProfileChanges, User, type UserStatus } from "../data/models/user.entity.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import { buildPage, type ListQuery, type Page } from "../lib/pagination.ts";
import type { PasswordHasher } from "../lib/security/password-hasher.ts";
import { assertPasswordPolicy } from "./password-policy.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import { type PublicUser, toPublicUser } from "./public-user.ts";
import type { RolesService } from "./roles.service.ts";

/** Un usuario del listado: sus datos públicos y los nombres de sus roles. */
export interface UserListEntry extends PublicUser {
  roles: string[];
}

export interface CreateUserInput {
  /** Quién lo crea. */
  actorPublicId: string;
  email: string;
  /** Contraseña inicial: quien administra se la entrega a la persona por un canal seguro. */
  password: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null | undefined;
  mobilePhone?: string | null | undefined;
  locale?: string | undefined;
  roleIds?: readonly string[] | undefined;
}

export interface UsersServiceDeps {
  users: UserRepository;
  roleRepository: RoleRepository;
  hasher: PasswordHasher;
  /** Para proteger a los superadministradores al cambiar estados. */
  roles: RolesService;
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

    /** Alta por un administrador: con contraseña inicial y, si se piden, roles. Todo se valida antes de guardar. */
    async create(input: CreateUserInput): Promise<PublicUser> {
      const roleIds = [...new Set(input.roleIds ?? [])];
      await deps.roles.assertRolesGrantable(input.actorPublicId, roleIds);
      assertPasswordPolicy(input.password);
      const user = User.create({
        email: input.email,
        passwordHash: await deps.hasher.hash(input.password),
        firstName: input.firstName,
        lastName: input.lastName,
        countryDefault: input.countryDefault,
        mobilePhone: input.mobilePhone,
        locale: input.locale,
        // La contraseña la eligió quien da el alta y se entrega por otro canal: debe cambiarla al entrar.
        mustChangePassword: true,
      });
      await deps.users.add(user);
      if (roleIds.length > 0) await deps.roleRepository.setUserRoles(user.publicId, roleIds);
      return toPublicUser(user);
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
     * puede activar o desactivar a otro superadministrador. Si dos se desactivan a la vez, `users.update` impide que no quede ninguno.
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
      return toPublicUser(updated);
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
