import type { RequestHandler, Response } from "express";
import { parseBody } from "../../../../shared/http/validate.ts";
import { negotiateLocale } from "../../../../shared/i18n/locale.ts";
import type { ListSettings } from "../../application/use-cases/list-settings.use-case.ts";
import type { ResetSetting } from "../../application/use-cases/reset-setting.use-case.ts";
import type { UpdateSetting } from "../../application/use-cases/update-setting.use-case.ts";
import { updateSettingSchema } from "../schemas/setting.schemas.ts";

export interface SettingsControllerDeps {
  listSettings: ListSettings;
  updateSetting: UpdateSetting;
  resetSetting: ResetSetting;
  /** Quién hace la petición (lo sabe el módulo de autenticación). */
  currentUserId: (res: Response) => string;
}

function keyOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createSettingsController(deps: SettingsControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    const locale = negotiateLocale(req.get("accept-language"));
    res.json({ data: await deps.listSettings.execute(locale) });
  };

  const update: RequestHandler = async (req, res) => {
    const { value } = parseBody(updateSettingSchema, req.body);
    const setting = await deps.updateSetting.execute({
      key: keyOf(req.params.key),
      value,
      actorPublicId: deps.currentUserId(res),
      locale: negotiateLocale(req.get("accept-language")),
    });
    res.json({ setting });
  };

  const reset: RequestHandler = async (req, res) => {
    const locale = negotiateLocale(req.get("accept-language"));
    res.json({ setting: await deps.resetSetting.execute(keyOf(req.params.key), locale) });
  };

  return { list, update, reset };
}
