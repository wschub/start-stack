import type { RequestHandler } from "express";
import { AppError } from "../lib/errors/app-error.ts";
import type { PermissionRegistry } from "../lib/permissions/permission.ts";
import type { RolesService } from "../services/roles.service.ts";
import { authenticatedUser } from "../lib/http/locals.ts";

/** Crea el middleware que exige un permiso. Debe ir después de `requireAuth`. */
export type PermissionGuard = (permission: string) => RequestHandler;

/**
 * Los permisos se consultan en cada petición (no viajan en el token): un cambio de rol se aplica al
 * instante. Pedir un permiso que ningún módulo ha registrado es un error de programación y falla al
 * montar las rutas, no en producción con la primera petición.
 */
export function createPermissionGuard(deps: {
  registry: PermissionRegistry;
  roles: Pick<RolesService, "getUserAccess">;
}): PermissionGuard {
  return (permission) => {
    if (!deps.registry.has(permission)) {
      throw new Error(`Permission "${permission}" is not registered in the PermissionRegistry`);
    }
    return async (_req, res, next) => {
      const user = authenticatedUser(res);
      const access = await deps.roles.getUserAccess(user.publicId);
      if (!access.permissions.includes(permission)) {
        throw new AppError("forbidden", { code: "PERMISSION_DENIED" });
      }
      next();
    };
  };
}
