import type { Locale } from "../../entities/locale.ts";
import type { UseCase } from "../use-case.ts";
import type { SettingViewBuilder, SettingView } from "./setting-view.ts";
import type { SettingsService } from "./settings-service.ts";

/** Quita el valor guardado: el ajuste vuelve al de `.env` o al default. */
export interface ResetSettingInput {
  key: string;
  locale: Locale;
}

export class ResetSetting implements UseCase<ResetSettingInput, SettingView> {
  private readonly settings: SettingsService;
  private readonly views: SettingViewBuilder;

  constructor(deps: { settings: SettingsService; views: SettingViewBuilder }) {
    this.settings = deps.settings;
    this.views = deps.views;
  }

  async execute({ key, locale }: ResetSettingInput): Promise<SettingView> {
    const resolved = await this.settings.reset(key);
    return this.views.build(resolved, locale);
  }
}
