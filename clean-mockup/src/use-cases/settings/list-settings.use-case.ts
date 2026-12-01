import type { Locale } from "../../entities/locale.ts";
import type { UseCase } from "../use-case.ts";
import type { SettingViewBuilder, SettingView } from "./setting-view.ts";
import type { SettingsService } from "./settings-service.ts";

export interface ListSettingsInput {
  locale: Locale;
}

export class ListSettings implements UseCase<ListSettingsInput, SettingView[]> {
  private readonly settings: SettingsService;
  private readonly views: SettingViewBuilder;

  constructor(deps: { settings: SettingsService; views: SettingViewBuilder }) {
    this.settings = deps.settings;
    this.views = deps.views;
  }

  async execute({ locale }: ListSettingsInput): Promise<SettingView[]> {
    const resolved = await this.settings.resolveAll();
    return Promise.all(resolved.map((setting) => this.views.build(setting, locale)));
  }
}
