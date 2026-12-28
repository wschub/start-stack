"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createColumns, DataTableLocal } from "@/components/data-table";
import { DateCell } from "@/components/data-table/cells";
import { PageHeader } from "@/components/layout/page-header";
import { settingsResource } from "../resource";
import type { SettingRow } from "../settings-api";
import { type SettingsAccess, SettingsAccessContext } from "../settings-context";
import { SettingControl } from "./setting-control";
import { SettingSource } from "./setting-source";

const col = createColumns<SettingRow>()(settingsResource);
const getRowId = (setting: SettingRow) => setting.key;

interface Props extends SettingsAccess {
  settings: SettingRow[];
}

export function SettingsScreen({ settings, canManage, roles }: Props) {
  const { t, i18n } = useTranslation();
  const columns = useMemo(
    () => [
      col.custom("name", {
        label: t("settings.columns.name"),
        sortBy: "label",
        hideable: false,
        render: ({ label, description }) => (
          <div className="flex w-72 flex-col whitespace-normal">
            <span className="font-medium">{label}</span>
            <span className="text-muted-foreground text-xs">{description}</span>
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
        render: ({ group }) =>
          i18n.exists(`settings.groups.${group}`)
            ? t(`settings.groups.${group}` as "settings.groups.registration")
            : group,
      }),
      col.custom("updatedAt", {
        label: t("settings.columns.updatedAt"),
        sortBy: "updatedAt",
        render: ({ updatedAt, updatedBy }) =>
          updatedAt ? (
            <div className="flex flex-col text-xs">
              <DateCell value={updatedAt} withTime />
              {updatedBy ? (
                <span className="text-muted-foreground">
                  {t("settings.by", { email: updatedBy })}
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
  const access = useMemo(() => ({ canManage, roles }), [canManage, roles]);
  return (
    <SettingsAccessContext value={access}>
      <PageHeader title={t("pages.settings.title")} description={t("pages.settings.description")} />
      <DataTableLocal<SettingRow>
        tableId="settings"
        columns={columns}
        rows={settings}
        getRowId={getRowId}
      />
    </SettingsAccessContext>
  );
}
