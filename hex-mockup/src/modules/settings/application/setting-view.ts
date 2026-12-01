import type { Locale } from "../../../shared/i18n/locale.ts";
import type { SettingType } from "../../../shared/settings/setting.ts";
import type { RoleRepository } from "../../auth/domain/repositories/role.repository.ts";
import type { SettingChecks } from "./setting-checks.ts";
import type { SettingActor } from "./ports/settings.repository.ts";
import type { ResolvedSetting, SettingSource } from "./settings-service.ts";

export interface SettingView {
  key: string;
  group: string;
  type: SettingType;
  value: unknown;
  /** Para un ajuste `role`: el nombre del rol, para que la interfaz no necesite `roles:read`. */
  valueLabel?: string | null;
  default: unknown;
  source: SettingSource;
  label: string;
  description: string;
  options?: readonly string[];
  envVar?: string;
  /** El valor guardado dejó de cumplir sus reglas (p. ej. el rol ya no existe o dejó de ser de solo lectura). */
  warning?: string;
  updatedAt: string | null;
  updatedBy: SettingActor | null;
}

/** Convierte un ajuste resuelto en lo que devuelve la API, en el idioma de la petición. */
export class SettingViewBuilder {
  private readonly roles: Pick<RoleRepository, "findByPublicId">;
  private readonly checks: SettingChecks;

  constructor(deps: { roles: Pick<RoleRepository, "findByPublicId">; checks: SettingChecks }) {
    this.roles = deps.roles;
    this.checks = deps.checks;
  }

  async build(resolved: ResolvedSetting, locale: Locale): Promise<SettingView> {
    const { definition, value } = resolved;
    const view: SettingView = {
      key: definition.key,
      group: definition.group,
      type: definition.type,
      value,
      default: definition.default,
      source: resolved.source,
      label: definition.label[locale],
      description: definition.description[locale],
      updatedAt: resolved.updatedAt?.toISOString() ?? null,
      updatedBy: resolved.updatedBy,
    };
    if (definition.options) view.options = definition.options;
    if (definition.envVar) view.envVar = definition.envVar;
    if (definition.type === "role") {
      const role = typeof value === "string" ? await this.roles.findByPublicId(value) : null;
      view.valueLabel = role?.name ?? null;
    }
    const check = this.checks.get(definition.key);
    if (check && value !== null && value !== undefined) {
      const problem = await check(value);
      if (problem) view.warning = problem;
    }
    return view;
  }
}
