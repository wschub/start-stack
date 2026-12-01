import type { SettingsReader, WarnLogger } from "../../../../shared/settings/settings-reader.ts";
import type { SettingInspector } from "../../../settings/application/services/setting-inspector.ts";
import type { RegistrationPolicy } from "../ports/registration-policy.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";
import { AUTH_SETTING } from "../auth-settings.ts";

export interface SettingsRegistrationPolicyDeps {
  settings: SettingsReader;
  roles: RoleRepository;
  /** La comprobación del rol por defecto (la misma que valida el ajuste al escribirlo). */
  inspector: SettingInspector;
  logger: WarnLogger;
}

/** Implementa la política de registro leyendo los ajustes en cada uso (con la caché corta del servicio de ajustes). */
export class SettingsRegistrationPolicy implements RegistrationPolicy {
  private readonly settings: SettingsReader;
  private readonly roles: RoleRepository;
  private readonly inspector: SettingInspector;
  private readonly logger: WarnLogger;

  constructor(deps: SettingsRegistrationPolicyDeps) {
    this.settings = deps.settings;
    this.roles = deps.roles;
    this.inspector = deps.inspector;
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
      const problem = await this.inspector.check(roleId);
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
