import { AppError } from "../../../../shared/errors/app-error.ts";
import type { PermissionRegistry } from "../../../../shared/permissions/permission.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import { type RoleView, toRoleView } from "../dtos/role-view.ts";
import { assertKnownPermissions } from "../services/known-permissions.ts";
import type { SyncRoleClaims } from "../services/sync-role-claims.ts";

export interface UpdateRoleInput {
  publicId: string;
  /** Solo cambian los campos presentes. */
  changes: {
    name?: string | undefined;
    description?: string | null | undefined;
    permissions?: readonly string[] | undefined;
  };
}

export class UpdateRole {
  private readonly roles: RoleRepository;
  private readonly registry: PermissionRegistry;
  private readonly claims: SyncRoleClaims | undefined;

  constructor(deps: {
    roles: RoleRepository;
    registry: PermissionRegistry;
    /** Copia los nombres de rol a la identidad externa cuando un rol cambia de nombre. */
    claims?: SyncRoleClaims;
  }) {
    this.roles = deps.roles;
    this.registry = deps.registry;
    this.claims = deps.claims;
  }

  async execute(input: UpdateRoleInput): Promise<RoleView> {
    const role = await this.roles.findByPublicId(input.publicId);
    if (!role) throw new AppError("not_found", { code: "ROLE_NOT_FOUND" });
    // Antes que cualquier otra validación: un rol de sistema no se toca, mande lo que mande.
    role.assertEditable();
    assertKnownPermissions(this.registry, input.changes.permissions);

    const updated = role.update(input.changes);
    await this.roles.update(updated);
    // Los claims llevan solo el nombre: cambiar permisos o descripción no los afecta.
    if (updated.name !== role.name) {
      await this.claims?.syncUsers(await this.roles.findUserIdsByRole(role.publicId));
    }
    const counts = await this.roles.countUsers([updated.publicId]);
    return toRoleView(updated, this.registry, counts.get(updated.publicId) ?? 0);
  }
}
