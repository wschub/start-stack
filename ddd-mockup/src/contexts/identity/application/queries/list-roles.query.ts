import type { PermissionRegistry } from "../../../../shared/permissions/permission.ts";
import { buildPage, type ListQuery, type Page } from "../../../../shared/pagination.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import { type RoleView, toRoleView } from "../dtos/role-view.ts";

/** Una página de roles según la consulta (por defecto, primero los de sistema y después el resto por nombre). */
export class ListRoles {
  private readonly roles: RoleRepository;
  private readonly registry: PermissionRegistry;

  constructor(deps: { roles: RoleRepository; registry: PermissionRegistry }) {
    this.roles = deps.roles;
    this.registry = deps.registry;
  }

  async execute(query: ListQuery): Promise<Page<RoleView>> {
    const { items, total } = await this.roles.search(query);
    const counts = await this.roles.countUsers(items.map((role) => role.publicId));
    return buildPage(
      items.map((role) => toRoleView(role, this.registry, counts.get(role.publicId) ?? 0)),
      query,
      total,
    );
  }
}
