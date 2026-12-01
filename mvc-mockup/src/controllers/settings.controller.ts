import type { RequestHandler } from "express";
import { authenticatedUser } from "../lib/http/locals.ts";
import { parseBody } from "../lib/http/validate.ts";
import { negotiateLocale } from "../lib/i18n/locale.ts";
import { updateSettingSchema } from "../schemas/setting.schemas.ts";
import type { SettingsService } from "../services/settings.service.ts";

export interface SettingsControllerDeps {
  settings: SettingsService;
}

function keyOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createSettingsController(deps: SettingsControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    const locale = negotiateLocale(req.get("accept-language"));
    res.json({ data: await deps.settings.list(locale) });
  };

  const update: RequestHandler = async (req, res) => {
    const { value } = parseBody(updateSettingSchema, req.body);
    const setting = await deps.settings.update({
      key: keyOf(req.params.key),
      value,
      actorPublicId: authenticatedUser(res).publicId,
      locale: negotiateLocale(req.get("accept-language")),
    });
    res.json({ setting });
  };

  const reset: RequestHandler = async (req, res) => {
    const locale = negotiateLocale(req.get("accept-language"));
    res.json({ setting: await deps.settings.restore(keyOf(req.params.key), locale) });
  };

  return { list, update, reset };
}
