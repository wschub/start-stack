import type { ListSettingsInput } from "../../use-cases/settings/list-settings.use-case.ts";
import type { ResetSettingInput } from "../../use-cases/settings/reset-setting.use-case.ts";
import type { SettingView } from "../../use-cases/settings/setting-view.ts";
import type { UpdateSettingInput } from "../../use-cases/settings/update-setting.use-case.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import { currentUser } from "../http/current-user.ts";
import { type Controller, ok } from "../http/http.ts";
import { negotiateLocale } from "../http/negotiate-locale.ts";
import { parseBody } from "../http/parse-body.ts";
import { updateSettingSchema } from "../schemas/setting.schemas.ts";

export interface SettingsControllerDeps {
  listSettings: UseCase<ListSettingsInput, SettingView[]>;
  updateSetting: UseCase<UpdateSettingInput, SettingView>;
  resetSetting: UseCase<ResetSettingInput, SettingView>;
}

export function createSettingsController(deps: SettingsControllerDeps) {
  const list: Controller = async (request) => {
    const locale = negotiateLocale(request.headers["accept-language"]);
    return ok({ data: await deps.listSettings.execute({ locale }) });
  };

  const update: Controller = async (request) => {
    const { value } = parseBody(updateSettingSchema, request.body);
    const setting = await deps.updateSetting.execute({
      key: request.params.key ?? "",
      value,
      actorPublicId: currentUser(request).publicId,
      locale: negotiateLocale(request.headers["accept-language"]),
    });
    return ok({ setting });
  };

  const reset: Controller = async (request) => {
    const locale = negotiateLocale(request.headers["accept-language"]);
    return ok({
      setting: await deps.resetSetting.execute({ key: request.params.key ?? "", locale }),
    });
  };

  return { list, update, reset };
}
