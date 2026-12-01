import type { SettingsReader, WarnLogger } from "../lib/settings/settings-reader.ts";
import type { SettingCheck } from "../lib/settings/setting-checks.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import { AUTH_SETTING } from "./auth-settings.ts";

export interface RegistrationPolicyDeps {
  settings: SettingsReader;
  roles: RoleRepository;
  /** La comprobación del rol por defecto (misma que valida el ajuste al escribirlo). */
  checkDefaultRole: SettingCheck;
  logger: WarnLogger;
}

/** Qué permite hoy el registro: si está abierto y qué rol reciben las cuentas nuevas. Lee los ajustes en cada uso. */
export function createRegistrationPolicy(deps: RegistrationPolicyDeps) {
  const { settings, roles, checkDefaultRole, logger } = deps;

  return {
    async isOpen(): Promise<boolean> {
      return (await settings.get(AUTH_SETTING.publicRegistration)) === true;
    },

    /**
     * Da a la cuenta recién creada el rol por defecto. Nunca hace fallar el registro: si el rol ya no existe, dejó de ser
     * de solo lectura o no se puede asignar, la cuenta queda sin rol y se escribe un aviso.
     */
    async assignDefaultRole(userPublicId: string): Promise<void> {
      const roleId = await settings.get(AUTH_SETTING.defaultRegistrationRole);
      if (typeof roleId !== "string") return;
      try {
        const problem = await checkDefaultRole(roleId);
        if (problem) {
          logger.warn(
            { setting: AUTH_SETTING.defaultRegistrationRole, roleId, problem },
            "the default registration role is not usable: the account was created without a role",
          );
          return;
        }
        await roles.setUserRoles(userPublicId, [roleId]);
      } catch (error) {
        logger.warn(
          { setting: AUTH_SETTING.defaultRegistrationRole, roleId, err: error },
          "could not assign the default registration role: the account was created without a role",
        );
      }
    },
  };
}

export type RegistrationPolicy = ReturnType<typeof createRegistrationPolicy>;
