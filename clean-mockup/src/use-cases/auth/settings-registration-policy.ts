import type { SettingsReader, WarnLogger } from "../settings/settings-reader.ts";
import type { SettingCheck } from "../settings/setting-checks.ts";
import type { RegistrationPolicy } from "./ports/registration-policy.ts";
import type { RoleRepository } from "./ports/role.repository.ts";
import { AUTH_SETTING } from "./settings.ts";

export interface SettingsRegistrationPolicyDeps {
  settings: SettingsReader;
  roles: RoleRepository;
  /** La comprobación del rol por defecto (misma que valida el ajuste al escribirlo). */
  checkDefaultRole: SettingCheck;
  logger: WarnLogger;
}

/** Implementa la política de registro leyendo los ajustes en cada uso (con la caché corta del servicio de ajustes). */
export class SettingsRegistrationPolicy implements RegistrationPolicy {
  private readonly settings: SettingsReader;
  private readonly roles: RoleRepository;
  private readonly checkDefaultRole: SettingCheck;
  private readonly logger: WarnLogger;

  constructor(deps: SettingsRegistrationPolicyDeps) {
    this.settings = deps.settings;
    this.roles = deps.roles;
    this.checkDefaultRole = deps.checkDefaultRole;
    this.logger = deps.logger;
  }

  async isOpen(): Promise<boolean> {
    return (await this.settings.get(AUTH_SETTING.publicRegistration)) === true;
  }

  /**
   * Da a la cuenta recién creada el rol por defecto. Nunca hace fallar el registro: si el rol ya no existe, dejó de ser
   * de solo lectura o no se puede asignar, la cuenta queda sin rol y se escribe un aviso.
   */
  async assignDefaultRole(userPublicId: string): Promise<void> {
    const roleId = await this.settings.get(AUTH_SETTING.defaultRegistrationRole);
    if (typeof roleId !== "string") return;
    try {
      const problem = await this.checkDefaultRole(roleId);
      if (problem) {
        this.logger.warn(
          { setting: AUTH_SETTING.defaultRegistrationRole, roleId, problem },
          "the default registration role is not usable: the account was created without a role",
        );
        return;
      }
      await this.roles.setUserRoles(userPublicId, [roleId]);
    } catch (error) {
      this.logger.warn(
        { setting: AUTH_SETTING.defaultRegistrationRole, roleId, err: error },
        "could not assign the default registration role: the account was created without a role",
      );
    }
  }
}
