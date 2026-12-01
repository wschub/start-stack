import { AppError } from "../../../../shared/errors/app-error.ts";
import type { Locale } from "../../../../shared/i18n/locale.ts";
import type { SettingRegistry } from "../../../../shared/settings/setting.ts";
import type { SettingInspectors } from "../services/setting-inspector.ts";
import type { SettingView, SettingViewBuilder } from "../services/setting-view.ts";
import type { SettingsService } from "../services/settings-service.ts";

export interface UpdateSettingInput {
  key: string;
  value: unknown;
  actorPublicId: string;
  locale: Locale;
}

function invalidValue(code: string): AppError {
  return new AppError("validation", {
    code: "VALIDATION_ERROR",
    details: { issues: [{ field: "value", code }] },
  });
}

export class UpdateSetting {
  private readonly settings: SettingsService;
  private readonly registry: SettingRegistry;
  private readonly inspectors: SettingInspectors;
  private readonly views: SettingViewBuilder;

  constructor(deps: {
    settings: SettingsService;
    registry: SettingRegistry;
    inspectors: SettingInspectors;
    views: SettingViewBuilder;
  }) {
    this.settings = deps.settings;
    this.registry = deps.registry;
    this.inspectors = deps.inspectors;
    this.views = deps.views;
  }

  async execute(input: UpdateSettingInput): Promise<SettingView> {
    const definition = this.registry.get(input.key);
    if (!definition) throw new AppError("not_found", { code: "SETTING_NOT_FOUND" });

    const parsed = definition.schema.safeParse(input.value);
    if (!parsed.success) throw invalidValue("INVALID_SETTING_VALUE");

    const problem = await this.inspectors.get(definition.key)?.check(parsed.data);
    if (problem) throw invalidValue(problem);

    const resolved = await this.settings.set(definition.key, parsed.data, input.actorPublicId);
    return this.views.build(resolved, input.locale);
  }
}
