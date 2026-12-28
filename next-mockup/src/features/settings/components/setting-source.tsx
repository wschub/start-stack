import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useSaveSetting } from "../hooks/use-save-setting";
import { type SettingRow, settingsApi } from "../settings-api";
import { useSettingsAccess } from "../settings-context";
import { ConfirmDialog } from "./confirm-dialog";

const VARIANTS = { default: "outline", env: "secondary", db: "default" } as const;

/** De dónde sale el valor y, si lo cambió alguien en la aplicación, «Restablecer». */
export function SettingSource({ setting }: { setting: SettingRow }) {
  const { canManage } = useSettingsAccess();
  const { t } = useTranslation();
  const { saving, error, run } = useSaveSetting();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant={VARIANTS[setting.source]} title={t(`settings.sourceHint.${setting.source}`)}>
        {t(`settings.source.${setting.source}`)}
      </Badge>
      {setting.source === "db" && canManage ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          disabled={saving}
          onClick={() => setConfirming(true)}
        >
          {t("settings.reset")}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("settings.confirmReset.title", { name: setting.label })}
        description={t("settings.confirmReset.description")}
        action={t("settings.confirmReset.confirm")}
        onConfirm={() => void run(() => settingsApi.reset(setting.key))}
      />
    </div>
  );
}
