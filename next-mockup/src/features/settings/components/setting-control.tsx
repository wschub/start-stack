import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { apiErrorText } from "@/lib/api/error-messages";
import { useSaveSetting } from "../hooks/use-save-setting";
import { PUBLIC_REGISTRATION_KEY } from "../resource";
import { type SettingRow, settingsApi, type SettingValue } from "../settings-api";
import { useSettingsAccess } from "../settings-context";
import { ConfirmDialog } from "./confirm-dialog";

const NONE = "__none__";

/** El control de un ajuste según su tipo. Interruptor y listas guardan al elegir; los campos, con su botón. */
export function SettingControl({ setting }: { setting: SettingRow }) {
  const { canManage, roles } = useSettingsAccess();
  const { t, i18n } = useTranslation();
  const { saving, error, setError, run } = useSaveSetting();
  const [confirming, setConfirming] = useState(false);
  const save = (value: SettingValue) => run(() => settingsApi.update(setting.key, value));

  let control: ReactNode;
  if (!canManage || (setting.type === "role" && !roles)) {
    control = <span className="text-sm">{textOf(setting, t)}</span>;
  } else if (setting.type === "boolean") {
    control = (
      <Switch
        aria-label={setting.label}
        checked={setting.value === true}
        disabled={saving}
        onCheckedChange={(next) => {
          // Abrir el registro a cualquiera pide confirmación; cerrarlo, no.
          if (setting.key === PUBLIC_REGISTRATION_KEY && next) setConfirming(true);
          else void save(next);
        }}
      />
    );
  } else if (setting.type === "enum") {
    const options = (setting.options ?? []).map((option) => ({ value: option, label: option }));
    control = (
      <Choice
        label={setting.label}
        value={String(setting.value)}
        options={options}
        disabled={saving}
        onChange={(next) => void save(next)}
      />
    );
  } else if (setting.type === "role") {
    const current = typeof setting.value === "string" ? setting.value : NONE;
    const options = [
      { value: NONE, label: t("settings.none") },
      ...(roles ?? []).map(({ publicId, name }) => ({ value: publicId, label: name })),
    ];
    // El vigente se ve aunque ya no se pueda elegir (borrado o cambiado): así se entiende el aviso.
    if (!options.some(({ value }) => value === current)) {
      options.push({ value: current, label: setting.valueLabel ?? current });
    }
    control = (
      <Choice
        label={setting.label}
        value={current}
        options={options}
        disabled={saving}
        onChange={(next) => void save(next === NONE ? null : next)}
      />
    );
  } else {
    control = <TextField setting={setting} disabled={saving} onSave={save} onInvalid={setError} />;
  }

  const warning = setting.warning && `settings.warnings.${setting.warning}`;
  return (
    <div className="flex w-64 flex-col gap-1 whitespace-normal">
      {control}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {setting.warning && warning ? (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          {i18n.exists(warning)
            ? t(warning as "settings.warnings.UNKNOWN_ROLE")
            : apiErrorText(setting.warning)}
        </p>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("settings.confirmOpen.title")}
        description={t("settings.confirmOpen.description")}
        action={t("settings.confirmOpen.confirm")}
        onConfirm={() => void save(true)}
      />
    </div>
  );
}

function textOf(
  { type, value, valueLabel }: SettingRow,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (type === "boolean") return t(value === true ? "table.yes" : "table.no");
  if (type === "role") return valueLabel ?? t("settings.none");
  return value === null || value === "" ? "—" : String(value);
}

interface ChoiceProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}

function Choice({ label, value, options, disabled, onChange }: ChoiceProps) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger size="sm" className="w-56" aria-label={label}>
        <SelectValue>
          {options.find((option) => option.value === value)?.label ?? value}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface TextFieldProps {
  setting: SettingRow;
  disabled: boolean;
  onSave: (value: SettingValue) => Promise<boolean>;
  onInvalid: (message: string) => void;
}

function TextField({ setting, disabled, onSave, onInvalid }: TextFieldProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const stored = setting.value === null ? "" : String(setting.value);
  const text = draft ?? stored;
  const dirty = text !== stored;

  async function submit() {
    const isNumber = setting.type === "number";
    if (isNumber && (text.trim() === "" || !Number.isFinite(Number(text)))) {
      onInvalid(apiErrorText("INVALID_SETTING_VALUE"));
      return;
    }
    if (await onSave(isNumber ? Number(text) : text)) setDraft(null);
  }

  return (
    <form
      method="post"
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty) void submit();
      }}
    >
      <Input
        aria-label={setting.label}
        className="h-8 w-48"
        type={setting.type === "number" ? "number" : "text"}
        step="any"
        value={text}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={!dirty || disabled}>
        {t("settings.save")}
      </Button>
      {dirty ? (
        <span className="text-muted-foreground text-xs">{t("settings.unsaved")}</span>
      ) : null}
    </form>
  );
}
