import { definePermissions } from "../../../shared/permissions/permission.ts";

export const SETTINGS_PERMISSION = {
  read: "settings:read",
  manage: "settings:manage",
} as const;

export const SETTINGS_PERMISSIONS = definePermissions("settings", {
  [SETTINGS_PERMISSION.read]: { es: "Ver los ajustes", en: "View settings" },
  [SETTINGS_PERMISSION.manage]: { es: "Cambiar los ajustes", en: "Change settings" },
});
