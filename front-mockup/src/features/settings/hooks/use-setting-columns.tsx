import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createColumns } from "@/components/data-table";
import type { Setting } from "@/lib/api/types";
import { SettingControl } from "../components/setting-control";
import { SettingSource } from "../components/setting-source";
import { settingsResource } from "../resource";

const col = createColumns<Setting>()(settingsResource);

/** Las columnas de la tabla de ajustes: nombre (con la descripción debajo), valor, origen, grupo y último cambio. */
export function useSettingColumns() {
  const { t, i18n } = useTranslation();
  return useMemo(
    () => [
      col.custom("name", {
        label: t("settings.columns.name"),
        sortBy: "label",
        hideable: false,
        render: (setting) => (
          <div className="flex w-72 flex-col whitespace-normal">
            <span className="font-medium">{setting.label}</span>
            <span className="text-muted-foreground text-xs">{setting.description}</span>
          </div>
        ),
      }),
      col.custom("value", {
        label: t("settings.columns.value"),
        hideable: false,
        render: (setting) => <SettingControl setting={setting} />,
      }),
      col.custom("source", {
        label: t("settings.columns.source"),
        render: (setting) => <SettingSource setting={setting} />,
      }),
      col.custom("group", {
        label: t("settings.columns.group"),
        sortBy: "group",
        render: (setting) =>
          i18n.exists(`settings.groups.${setting.group}`)
            ? t(`settings.groups.${setting.group}` as "settings.groups.registration")
            : setting.group,
      }),
      col.custom("updatedAt", {
        label: t("settings.columns.updatedAt"),
        sortBy: "updatedAt",
        render: (setting) =>
          setting.updatedAt ? (
            <div className="flex flex-col text-xs">
              <span>
                {new Date(setting.updatedAt).toLocaleString(i18n.resolvedLanguage, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
              {setting.updatedBy ? (
                <span className="text-muted-foreground">
                  {t("settings.by", { email: setting.updatedBy.email })}
                </span>
              ) : null}
            </div>
          ) : (
            <span className="text-muted-foreground text-xs">{t("settings.never")}</span>
          ),
      }),
    ],
    [t, i18n],
  );
}
