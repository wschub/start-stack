import type { SettingInspector } from "../../../settings/application/services/setting-inspector.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";

/**
 * El rol por defecto del registro lo reciben cuentas que se crean solas: no puede ser de sistema (SUPER_ADMIN) y solo
 * puede contener permisos de lectura (`*:read`). Si no, cualquiera podría crearse una cuenta con poder de escritura.
 * El rol se puede editar después, así que esto también se comprueba al registrar.
 */
export function defaultRegistrationRoleInspector(roles: RoleRepository): SettingInspector {
  return {
    async check(value) {
      if (value === null || value === undefined) return null;
      const role = typeof value === "string" ? await roles.findByPublicId(value) : null;
      if (!role) return "UNKNOWN_ROLE";
      if (role.isSystem) return "SYSTEM_ROLE_NOT_ALLOWED";
      if (role.permissions.some((permission) => !permission.endsWith(":read"))) {
        return "ROLE_NOT_READ_ONLY";
      }
      return null;
    },
    async label(value) {
      const role = typeof value === "string" ? await roles.findByPublicId(value) : null;
      return role?.name ?? null;
    },
  };
}
