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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useRoles } from "@/features/users/hooks/use-user-queries";
import { apiErrorText } from "@/lib/api/error-messages";
import type { Role, Setting } from "@/lib/api/types";
import { useUpdateSetting, valueErrorText } from "../hooks/use-settings";
import { PUBLIC_REGISTRATION_KEY } from "../resource";

const NONE = "__none__";

/** Lo que ya se sabe en el cliente de un rol por defecto: no de sistema y solo permisos de lectura. El resto lo valida la API. */
const isAssignable = (role: Role) =>
  !role.isSystem && role.permissions.every((permission) => permission.endsWith(":read"));

/**
 * El control de un ajuste según su tipo: interruptor (guarda al instante), campo con botón «Guardar» (no guarda en cada
 * tecla), selector o selector de rol. Sin `settings:manage` el valor es de solo lectura. Los fallos de la API salen
 * debajo del propio control, traducidos.
 */
export function SettingControl({ setting }: { setting: Setting }) {
  const { t } = useTranslation();
  const canManage = useCan()("settings:manage");
  const { roles, allowed: canReadRoles } = useRoles();
  const update = useUpdateSetting();
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const stored = setting.value === null || setting.value === undefined ? "" : String(setting.value);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? stored;
  const dirty = draft !== null && draft !== stored;

  const save = async (value: unknown, label?: string | null) => {
    setError(null);
    try {
      await update.mutateAsync({ key: setting.key, value, label });
      setDraft(null);
    } catch (failure) {
      setError(valueErrorText(failure));
    }
  };

  const saveText = () => {
    if (setting.type === "number") {
      const parsed = text.trim() === "" ? Number.NaN : Number(text);
      if (Number.isNaN(parsed)) return setError(apiErrorText("INVALID_SETTING_VALUE"));
      return void save(parsed);
    }
    void save(text);
  };

  const readOnlyText =
    setting.type === "boolean"
      ? setting.value === true
        ? t("table.yes")
        : t("table.no")
      : setting.type === "role"
        ? (setting.valueLabel ?? t("settings.none"))
        : stored === ""
          ? "—"
          : stored;
  // Sin permiso para cambiarlo, o (rol por defecto) sin permiso para leer los roles entre los que elegir.
  const readOnly = !canManage || (setting.type === "role" && !canReadRoles);

  let control;
  if (readOnly) {
    control = (
      <span className="text-sm" data-testid={`setting-readonly-${setting.key}`}>
        {readOnlyText}
      </span>
    );
  } else if (setting.type === "boolean") {
    control = (
      <Switch
        aria-label={setting.label}
        checked={setting.value === true}
        disabled={update.isPending}
        onCheckedChange={(next) => {
          // Abrir el registro público pide confirmación; cerrarlo no.
          if (setting.key === PUBLIC_REGISTRATION_KEY && next) setConfirmOpen(true);
          else void save(next);
        }}
      />
    );
  } else if (setting.type === "enum") {
    control = (
      <Select value={stored} onValueChange={(next) => void save(next)}>
        <SelectTrigger size="sm" className="w-48" aria-label={setting.label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(setting.options ?? []).map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (setting.type === "role") {
    const choices = roles.filter(isAssignable);
    const current = typeof setting.value === "string" ? setting.value : null;
    // El rol vigente se ve aunque ya no sea elegible (borrado o editado): así se entiende el aviso.
    const known = choices.some((role) => role.publicId === current);
    control = (
      <Select
        value={current ?? NONE}
        onValueChange={(next) => {
          if (next === NONE) return void save(null, null);
          void save(next, roles.find((role) => role.publicId === next)?.name ?? null);
        }}
      >
        <SelectTrigger size="sm" className="w-56" aria-label={setting.label}>
          <SelectValue>
            {current ? (setting.valueLabel ?? current) : t("settings.none")}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t("settings.none")}</SelectItem>
          {current && !known ? (
            <SelectItem value={current}>{setting.valueLabel ?? current}</SelectItem>
          ) : null}
          {choices.map((role) => (
            <SelectItem key={role.publicId} value={role.publicId}>
              {role.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else {
    control = (
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty) saveText();
        }}
      >
        <Input
          aria-label={setting.label}
          className="h-8 w-48"
          type={setting.type === "number" ? "number" : "text"}
          value={text}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!dirty || update.isPending}>
          {t("settings.save")}
        </Button>
        {dirty ? (
          <span className="text-muted-foreground text-xs">{t("settings.unsaved")}</span>
        ) : null}
      </form>
    );
  }

  return (
    <div className="flex w-64 flex-col gap-1 whitespace-normal">
      {control}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {setting.warning ? (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          {warningText(setting.warning, t)}
        </p>
      ) : null}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.confirmOpen.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("settings.confirmOpen.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sheet.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void save(true)}>
              {t("settings.confirmOpen.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function warningText(code: string, t: (key: never) => string): string {
  const key = `settings.warnings.${code}`;
  return (t as unknown as (key: string, options?: object) => string)(key, {
    defaultValue: apiErrorText(code),
  });
}
