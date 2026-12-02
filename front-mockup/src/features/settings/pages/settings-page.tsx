import { useTranslation } from "react-i18next";
import { DataTableLocal } from "@/components/data-table";
import { PageHeader } from "@/components/layout/page-header";
import type { Setting } from "@/lib/api/types";
import { useSettingColumns } from "../hooks/use-setting-columns";
import { useSettings } from "../hooks/use-settings";

const getRowId = (setting: Setting) => setting.key;

/** Los ajustes de la aplicación (`settings:read`; cambiarlos pide `settings:manage`). */
export function SettingsPage() {
  const { t } = useTranslation();
  const columns = useSettingColumns();
  const settings = useSettings();

  return (
    <>
      <PageHeader title={t("pages.settings.title")} description={t("pages.settings.description")} />
      <DataTableLocal<Setting>
        tableId="settings"
        columns={columns}
        rows={settings.data ?? []}
        getRowId={getRowId}
        isLoading={settings.isPending}
      />
    </>
  );
}
