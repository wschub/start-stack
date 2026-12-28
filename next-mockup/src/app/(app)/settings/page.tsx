import { Forbidden, PrivatePage } from "@/components/layout/private-page";
import { SettingsScreen } from "@/features/settings/components/settings-screen";
import type { SettingRow, SettingValue } from "@/features/settings/settings-api";
import type { Setting } from "@/lib/api/types";
import { readRoleOptions, readSettings } from "@/server/lists";
import { requireSession } from "@/server/session";

const toRow = (setting: Setting): SettingRow => ({
  key: setting.key,
  group: setting.group,
  type: setting.type,
  value: (setting.value ?? null) as SettingValue,
  source: setting.source,
  label: setting.label,
  description: setting.description,
  options: setting.options,
  valueLabel: setting.valueLabel,
  warning: setting.warning,
  updatedAt: setting.updatedAt,
  updatedBy: setting.updatedBy?.email ?? null,
});

export default async function Page() {
  const me = await requireSession("/settings");
  const can = (permission: string) => me.permissions.includes(permission);
  const canManage = can("settings:manage");
  // Antes de pedir ningún dato. La API lo vuelve a comprobar.
  const data = can("settings:read") ? await readAll(canManage && can("roles:read")) : "forbidden";
  return (
    <PrivatePage me={me}>
      {data === "forbidden" ? <Forbidden /> : <SettingsScreen {...data} canManage={canManage} />}
    </PrivatePage>
  );
}

/** Los ajustes y, solo para quien puede cambiarlos, los roles que se pueden dar a una cuenta nueva. A la vez. */
async function readAll(withRoles: boolean) {
  const [settings, roles] = await Promise.all([
    readSettings(),
    withRoles ? readRoleOptions("assignable") : undefined,
  ]);
  if (settings === "forbidden") return settings;
  return { settings: settings.map(toRow), roles: roles === "failed" ? undefined : roles };
}
