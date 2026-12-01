import { Check, Minus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

export function TextCell({ value }: { value: unknown }) {
  return value === null || value === undefined || value === "" ? (
    <span className="text-muted-foreground">—</span>
  ) : (
    <span>{String(value)}</span>
  );
}

export function NumberCell({
  value,
  options,
}: {
  value: unknown;
  options?: Intl.NumberFormatOptions;
}) {
  const { i18n } = useTranslation();
  if (typeof value !== "number") return <TextCell value={value} />;
  return (
    <span className="tabular-nums">{value.toLocaleString(i18n.resolvedLanguage, options)}</span>
  );
}

export function DateCell({ value, withTime }: { value: unknown; withTime?: boolean }) {
  const { i18n } = useTranslation();
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return <TextCell value={value} />;
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString(i18n.resolvedLanguage, {
        dateStyle: "medium",
        ...(withTime ? { timeStyle: "short" } : {}),
      })}
    </time>
  );
}

export function BooleanCell({ value }: { value: unknown }) {
  const { t } = useTranslation();
  return value ? (
    <span className="inline-flex items-center gap-1">
      <Check className="size-4" aria-hidden />
      <span className="sr-only">{t("table.yes")}</span>
    </span>
  ) : (
    <span className="text-muted-foreground inline-flex items-center gap-1">
      <Minus className="size-4" aria-hidden />
      <span className="sr-only">{t("table.no")}</span>
    </span>
  );
}

export interface BadgeStyle {
  /** Texto a mostrar por valor (si no, el valor tal cual). */
  labels?: Record<string, string>;
  variants?: Record<string, BadgeVariant>;
}

/** Uno o varios valores como badges (p. ej. los roles de un usuario o su estado). */
export function BadgeCell({ value, style }: { value: unknown; style?: BadgeStyle }) {
  const values = Array.isArray(value)
    ? value.map(String)
    : value == null || value === ""
      ? []
      : [String(value)];
  if (values.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {values.map((item) => (
        <Badge key={item} variant={style?.variants?.[item] ?? "secondary"}>
          {style?.labels?.[item] ?? item}
        </Badge>
      ))}
    </span>
  );
}
