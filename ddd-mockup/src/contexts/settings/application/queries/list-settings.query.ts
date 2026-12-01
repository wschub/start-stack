import type { Locale } from "../../../../shared/i18n/locale.ts";
import type { SettingViewBuilder, SettingView } from "../services/setting-view.ts";
import type { SettingsService } from "../services/settings-service.ts";

export class ListSettings {
  private readonly settings: SettingsService;
  private readonly views: SettingViewBuilder;

  constructor(deps: { settings: SettingsService; views: SettingViewBuilder }) {
    this.settings = deps.settings;
    this.views = deps.views;
  }

  async execute(locale: Locale): Promise<SettingView[]> {
    const resolved = await this.settings.resolveAll();
    return Promise.all(resolved.map((setting) => this.views.build(setting, locale)));
  }
}
