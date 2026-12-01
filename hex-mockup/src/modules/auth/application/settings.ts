import { settingSchemas } from "../../../shared/settings/schemas.ts";
import { defineSettings } from "../../../shared/settings/setting.ts";

export const AUTH_SETTING = {
  publicRegistration: "public_registration",
  defaultRegistrationRole: "default_registration_role",
} as const;

export const AUTH_SETTINGS = defineSettings([
  {
    key: AUTH_SETTING.publicRegistration,
    type: "boolean",
    group: "registration",
    default: false,
    // Sin BD ni caché, el registro se cierra aunque `.env` lo abra: nunca se abre por un fallo.
    failSafe: false,
    schema: settingSchemas.boolean(),
    envVar: "PUBLIC_REGISTRATION",
    label: { es: "Registro público", en: "Public registration" },
    description: {
      es: "Cualquier persona puede crear su cuenta. Las cuentas nuevas nacen sin permisos, salvo las del rol por defecto.",
      en: "Anyone can create their own account. New accounts have no permissions, except those of the default role.",
    },
  },
  {
    key: AUTH_SETTING.defaultRegistrationRole,
    type: "role",
    group: "registration",
    default: null,
    failSafe: null,
    schema: settingSchemas.roleOrNull(),
    label: { es: "Rol por defecto al registrarse", en: "Default role on sign-up" },
    description: {
      es: "Rol que reciben las cuentas que se registran solas. Solo puede tener permisos de lectura. Vacío: sin rol.",
      en: "Role given to accounts that sign up on their own. It can only have read permissions. Empty: no role.",
    },
  },
]);
