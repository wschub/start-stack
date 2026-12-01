import type { Locale } from "../../../../shared/i18n/locale.ts";
import type { SettingViewBuilder, SettingView } from "../services/setting-view.ts";
import type { SettingsService } from "../services/settings-service.ts";

/** Quita el valor guardado: el ajuste vuelve al de `.env` o al default. */
export class ResetSetting {
  private readonly settings: SettingsService;
  private readonly views: SettingViewBuilder;

  constructor(deps: { settings: SettingsService; views: SettingViewBuilder }) {
    this.settings = deps.settings;
    this.views = deps.views;
  }

  async execute(key: string, locale: Locale): Promise<SettingView> {
    const resolved = await this.settings.reset(key);
    return this.views.build(resolved, locale);
  }
}
