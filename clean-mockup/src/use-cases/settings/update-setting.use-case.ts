import { AppError } from "../../entities/errors/app-error.ts";
import type { Locale } from "../../entities/locale.ts";
import type { UseCase } from "../use-case.ts";
import type { SettingRegistry } from "./setting.ts";
import type { SettingChecks } from "./setting-checks.ts";
import type { SettingView, SettingViewBuilder } from "./setting-view.ts";
import type { SettingsService } from "./settings-service.ts";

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

export class UpdateSetting implements UseCase<UpdateSettingInput, SettingView> {
  private readonly settings: SettingsService;
  private readonly registry: SettingRegistry;
  private readonly checks: SettingChecks;
  private readonly views: SettingViewBuilder;

  constructor(deps: {
    settings: SettingsService;
    registry: SettingRegistry;
    checks: SettingChecks;
    views: SettingViewBuilder;
  }) {
    this.settings = deps.settings;
    this.registry = deps.registry;
    this.checks = deps.checks;
    this.views = deps.views;
  }

  async execute(input: UpdateSettingInput): Promise<SettingView> {
    const definition = this.registry.get(input.key);
    if (!definition) throw new AppError("not_found", { code: "SETTING_NOT_FOUND" });

    const parsed = definition.schema.safeParse(input.value);
    if (!parsed.success) throw invalidValue("INVALID_SETTING_VALUE");

    const problem = await this.checks.get(definition.key)?.(parsed.data);
    if (problem) throw invalidValue(problem);

    const resolved = await this.settings.set(definition.key, parsed.data, input.actorPublicId);
    return this.views.build(resolved, input.locale);
  }
}
