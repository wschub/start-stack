import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { GroupToggle } from "./group-toggle";
import type { PermissionGroup } from "@/lib/api/types";

interface Props {
  groups: PermissionGroup[];
  value: string[];
  onChange: (value: string[]) => void;
  loading?: boolean;
  disabled?: boolean;
  /** Claves rechazadas por la API (`UNKNOWN_PERMISSION`): se señalan en el selector. */
  unknown?: string[];
}

/** Permisos agrupados por módulo, con «seleccionar todo» por grupo y un contador. */
export function PermissionPicker({ groups, value, onChange, loading, disabled, unknown }: Props) {
  const { t, i18n } = useTranslation();
  const selected = new Set(value);
  const total = groups.reduce((sum, group) => sum + group.permissions.length, 0);
  // Las claves marcadas que el catálogo ya no conoce se conservan (y se ven) para poder quitarlas.
  const known = new Set(groups.flatMap((group) => group.permissions.map((p) => p.key)));
  const orphans = value.filter((key) => !known.has(key));

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(selected);
    for (const key of keys) {
      if (on) next.add(key);
      else next.delete(key);
    }
    onChange([...next]);
  };

  const moduleLabel = (module: string) =>
    i18n.exists(`roles.modules.${module}`)
      ? t(`roles.modules.${module}` as "roles.modules.users")
      : module;

  if (loading) return <Skeleton className="h-32 w-full" />;

  return (
    <div className="flex flex-col gap-4" data-testid="permission-picker">
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {t("roles.sheet.selectedCount", { count: selected.size, total })}
      </p>
      {groups.map((group) => {
        const keys = group.permissions.map((p) => p.key);
        const count = keys.filter((key) => selected.has(key)).length;
        const all = count === keys.length;
        return (
          <fieldset key={group.module} className="flex flex-col gap-2">
            <legend className="mb-1 flex w-full items-center justify-between gap-2 text-sm font-medium">
              <label className="flex items-center gap-2">
                <GroupToggle
                  state={all ? true : count > 0 ? "mixed" : false}
                  disabled={disabled}
                  onToggle={() => toggle(keys, !all)}
                  aria-label={t("roles.sheet.selectGroup", { module: moduleLabel(group.module) })}
                />
                {moduleLabel(group.module)}
              </label>
              <span className="text-muted-foreground text-xs font-normal">
                {count}/{keys.length}
              </span>
            </legend>
            {group.permissions.map((permission) => (
              <label key={permission.key} className="ml-6 flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.has(permission.key)}
                  disabled={disabled}
                  onCheckedChange={(checked) => toggle([permission.key], checked === true)}
                />
                <span>{permission.label}</span>
                <code className="text-muted-foreground text-xs">{permission.key}</code>
              </label>
            ))}
          </fieldset>
        );
      })}
      {orphans.map((key) => (
        <label key={key} className="flex items-center gap-2 text-sm">
          <Checkbox checked disabled={disabled} onCheckedChange={() => toggle([key], false)} />
          <code className="text-xs">{key}</code>
        </label>
      ))}
      {unknown && unknown.length > 0 ? (
        <p role="alert" className="text-destructive text-sm">
          {t("apiErrors.UNKNOWN_PERMISSION")} {unknown.join(", ")}
        </p>
      ) : null}
    </div>
  );
}
