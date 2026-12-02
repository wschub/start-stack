import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCan } from "@/app/hooks";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Setting } from "@/lib/api/types";
import { useResetSetting } from "../hooks/use-settings";

const VARIANTS = { default: "outline", env: "secondary", db: "default" } as const;

/** De dónde sale el valor (badge) y, si lo cambió alguien en la aplicación, «Restablecer» (con confirmación breve). */
export function SettingSource({ setting }: { setting: Setting }) {
  const { t } = useTranslation();
  const canManage = useCan()("settings:manage");
  const reset = useResetSetting();
  const [confirm, setConfirm] = useState(false);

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
          disabled={reset.isPending}
          onClick={() => setConfirm(true)}
        >
          {t("settings.reset")}
        </Button>
      ) : null}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.confirmReset.title", { name: setting.label })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.confirmReset.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sheet.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => reset.mutate(setting.key)}>
              {t("settings.confirmReset.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
