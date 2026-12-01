import { definePermissions } from "../../../shared/permissions/permission.ts";

export const USERS_PERMISSION = {
  read: "users:read",
  update: "users:update",
  manage: "users:manage",
} as const;

export const USERS_PERMISSIONS = definePermissions("users", {
  [USERS_PERMISSION.read]: { es: "Ver usuarios", en: "View users" },
  [USERS_PERMISSION.update]: {
    es: "Activar y desactivar usuarios",
    en: "Activate and deactivate users",
  },
  [USERS_PERMISSION.manage]: {
    es: "Crear usuarios y generar su enlace de acceso",
    en: "Create users and generate their sign-in link",
  },
});
