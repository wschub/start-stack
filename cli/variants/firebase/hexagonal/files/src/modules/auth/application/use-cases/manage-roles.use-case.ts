import { buildPage, type ListQuery, type Page } from "../../../../shared/pagination.ts";
import { AppError } from "../../../../shared/errors/app-error.ts";
import type { PermissionRegistry } from "../../../../shared/permissions/permission.ts";
import { Role } from "../../domain/entities/role.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import { type RoleView, toRoleView } from "../role-view.ts";
import type { SyncRoleClaims } from "./sync-role-claims.use-case.ts";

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

const notFound = () => new AppError("not_found", { code: "ROLE_NOT_FOUND" });

/** Casos de uso de la gestión de roles: listar, ver, crear, editar y borrar. */
export class ManageRoles {
  private readonly roles: RoleRepository;
  private readonly registry: PermissionRegistry;
  private readonly claims: SyncRoleClaims | undefined;

  constructor(deps: {
    roles: RoleRepository;
    registry: PermissionRegistry;
    /** Copia los nombres de rol a la identidad externa cuando un rol cambia de nombre o se borra. */
    claims?: SyncRoleClaims;
  }) {
    this.roles = deps.roles;
    this.registry = deps.registry;
    this.claims = deps.claims;
  }

  async list(query: ListQuery): Promise<Page<RoleView>> {
    const { items, total } = await this.roles.search(query);
    const counts = await this.roles.countUsers(items.map((role) => role.publicId));
    return buildPage(
      items.map((role) => toRoleView(role, this.registry, counts.get(role.publicId) ?? 0)),
      query,
      total,
    );
  }

  async get(publicId: string): Promise<RoleView> {
    const role = await this.find(publicId);
    return toRoleView(role, this.registry, await this.userCountOf(role));
  }

  async create(input: RoleInput): Promise<RoleView> {
    this.assertKnownPermissions(input.permissions);
    const role = Role.create(input);
    await this.roles.add(role);
    return toRoleView(role, this.registry, 0);
  }

  async update(publicId: string, changes: RoleChangesInput): Promise<RoleView> {
    const role = await this.find(publicId);
    role.assertEditable();
    this.assertKnownPermissions(changes.permissions);
    const updated = role.update(changes);
    await this.roles.update(updated);
    // Los claims llevan solo el nombre: cambiar permisos o descripción no los afecta.
    if (updated.name !== role.name) await this.syncMembers(role.publicId);
    return toRoleView(updated, this.registry, await this.userCountOf(updated));
  }

  async remove(publicId: string): Promise<void> {
    const role = await this.find(publicId);
    role.assertEditable();
    const members = await this.roles.findUserIdsByRole(role.publicId);
    await this.roles.remove(role.publicId);
    await this.claims?.syncUsers(members);
  }

  private async syncMembers(rolePublicId: string): Promise<void> {
    if (!this.claims) return;
    await this.claims.syncUsers(await this.roles.findUserIdsByRole(rolePublicId));
  }

  private async userCountOf(role: Role): Promise<number> {
    return (await this.roles.countUsers([role.publicId])).get(role.publicId) ?? 0;
  }

  private async find(publicId: string): Promise<Role> {
    const role = await this.roles.findByPublicId(publicId);
    if (!role) throw notFound();
    return role;
  }

  private assertKnownPermissions(permissions: readonly string[] | undefined): void {
    const unknown = (permissions ?? []).filter((key) => !this.registry.has(key));
    if (unknown.length > 0) {
      throw new AppError("validation", {
        code: "UNKNOWN_PERMISSION",
        details: { issues: unknown.map((key) => ({ field: "permissions", code: key })) },
      });
    }
  }
}
