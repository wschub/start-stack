import { AppError } from "../lib/errors/app-error.ts";
import type { PermissionRegistry } from "../lib/permissions/permission.ts";
import { Role } from "../data/models/role.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import { buildPage, type ListQuery, type Page } from "../lib/pagination.ts";
import type { IdentitySync } from "./identity-sync.service.ts";
import { effectivePermissions, type RoleView, toRoleView } from "./role-view.ts";

export interface RoleInput {
  name: string;
  description?: string | null | undefined;
  permissions?: readonly string[] | undefined;
}

export interface RoleChangesInput {
  name?: string | undefined;
  description?: string | null | undefined;
  permissions?: readonly string[] | undefined;
}

export interface UserAccess {
  roles: { publicId: string; name: string }[];
  /** Unión de los permisos de todos sus roles. */
  permissions: string[];
  isSuperAdmin: boolean;
}

export interface RolesServiceDeps {
  roles: RoleRepository;
  users: UserRepository;
  registry: PermissionRegistry;
  /** Copia los nombres de rol a la identidad externa cuando cambian. */
  sync?: IdentitySync;
}

const notFound = () => new AppError("not_found", { code: "ROLE_NOT_FOUND" });

/** Roles y permisos: gestión de roles, asignación a usuarios y consulta de permisos efectivos. */
export function createRolesService(deps: RolesServiceDeps) {
  const { roles, registry } = deps;

  async function find(publicId: string): Promise<Role> {
    const role = await roles.findByPublicId(publicId);
    if (!role) throw notFound();
    return role;
  }

  function assertKnownPermissions(permissions: readonly string[] | undefined): void {
    const unknown = (permissions ?? []).filter((key) => !registry.has(key));
    if (unknown.length > 0) {
      throw new AppError("validation", {
        code: "UNKNOWN_PERMISSION",
        details: { issues: unknown.map((key) => ({ field: "permissions", code: key })) },
      });
    }
  }

  async function getUserAccess(userPublicId: string): Promise<UserAccess> {
    const userRoles = await roles.findByUser(userPublicId);
    const granted = new Set(userRoles.flatMap((role) => effectivePermissions(role, registry)));
    return {
      roles: userRoles.map((role) => ({ publicId: role.publicId, name: role.name })),
      // En el orden del catálogo, para que la respuesta sea estable.
      permissions: registry.keys().filter((key) => granted.has(key)),
      isSuperAdmin: userRoles.some((role) => role.isSuperAdmin()),
    };
  }

  return {
    getUserAccess,

    /** Permisos de un usuario concreto; falla si el usuario no existe. */
    async userAccessOf(userPublicId: string): Promise<UserAccess> {
      const user = await deps.users.findByPublicId(userPublicId);
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
      return getUserAccess(user.publicId);
    },

    /** Catálogo de permisos: el registro completo, agrupado por módulo. */
    catalog: () => registry.groups(),

    async list(query: ListQuery): Promise<Page<RoleView>> {
      const { items, total } = await roles.search(query);
      const counts = await roles.countUsers(items.map((role) => role.publicId));
      return buildPage(
        items.map((role) => toRoleView(role, registry, counts.get(role.publicId) ?? 0)),
        query,
        total,
      );
    },

    /**
     * Antes de crear un usuario con roles: todos deben existir y solo un superadministrador puede conceder
     * el rol de superadministrador.
     */
    async assertRolesGrantable(actorPublicId: string, roleIds: readonly string[]): Promise<void> {
      const requested = await Promise.all(roleIds.map((id) => roles.findByPublicId(id)));
      if (requested.some((role) => role === null)) {
        throw new AppError("validation", { code: "UNKNOWN_ROLE", details: { field: "roleIds" } });
      }
      if (requested.some((role) => role?.isSuperAdmin())) {
        const actor = await getUserAccess(actorPublicId);
        if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
      }
    },

    async get(publicId: string): Promise<RoleView> {
      const role = await find(publicId);
      const counts = await roles.countUsers([role.publicId]);
      return toRoleView(role, registry, counts.get(role.publicId) ?? 0);
    },

    async create(input: RoleInput): Promise<RoleView> {
      assertKnownPermissions(input.permissions);
      const role = Role.create(input);
      await roles.add(role);
      return toRoleView(role, registry, 0);
    },

    async update(publicId: string, changes: RoleChangesInput): Promise<RoleView> {
      const role = await find(publicId);
      role.assertEditable();
      assertKnownPermissions(changes.permissions);
      const updated = role.update(changes);
      await roles.update(updated);
      // Los claims llevan solo el nombre: cambiar permisos o descripción no los afecta.
      if (updated.name !== role.name) {
        await deps.sync?.syncUsers(await roles.findUserIdsByRole(role.publicId));
      }
      const counts = await roles.countUsers([updated.publicId]);
      return toRoleView(updated, registry, counts.get(updated.publicId) ?? 0);
    },

    async remove(publicId: string): Promise<void> {
      const role = await find(publicId);
      role.assertEditable();
      const members = await roles.findUserIdsByRole(role.publicId);
      await roles.remove(role.publicId);
      await deps.sync?.syncUsers(members);
    },

    /**
     * Sustituye los roles del usuario. Solo un superadministrador concede o retira el rol de
     * superadministrador, y nunca se queda el sistema sin ninguno activo.
     */
    async assignUserRoles(input: {
      actorPublicId: string;
      userPublicId: string;
      roleIds: readonly string[];
    }): Promise<UserAccess> {
      const user = await deps.users.findByPublicId(input.userPublicId);
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });

      const roleIds = [...new Set(input.roleIds)];
      const requested = await Promise.all(roleIds.map((id) => roles.findByPublicId(id)));
      if (requested.some((role) => role === null)) {
        throw new AppError("validation", { code: "UNKNOWN_ROLE", details: { field: "roleIds" } });
      }

      const current = await roles.findByUser(user.publicId);
      const superAdmin = current.find((role) => role.isSuperAdmin());
      const willBeSuperAdmin = requested.some((role) => role?.isSuperAdmin());

      if ((superAdmin !== undefined) !== willBeSuperAdmin) {
        // Solo un superadministrador concede o retira el rol: así nadie escala privilegios con el
        // permiso de asignar roles.
        const actor = await getUserAccess(input.actorPublicId);
        if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
      }
      if (superAdmin && !willBeSuperAdmin && user.isActive()) {
        const remaining = await roles.countActiveUsersWithRole(superAdmin.publicId);
        if (remaining <= 1) throw new AppError("conflict", { code: "LAST_SUPER_ADMIN" });
      }

      await roles.setUserRoles(user.publicId, roleIds);
      await deps.sync?.syncUser(user.publicId);
      return getUserAccess(user.publicId);
    },
  };
}

export type RolesService = ReturnType<typeof createRolesService>;
