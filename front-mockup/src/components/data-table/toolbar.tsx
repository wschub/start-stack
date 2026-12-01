import type { Column } from "@tanstack/react-table";
import { Columns3, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FilterValue } from "@/lib/api/list-params";
import type { FilterDeclaration, SelectOption } from "./types";
import type { TableParams } from "./url-state";

const ALL = "__all__";
const SEARCH_DELAY_MS = 300;

/** Búsqueda global `q`: se aplica tras una pausa al escribir, y sigue a la URL si cambia desde fuera. */
function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  // Si la URL cambia desde fuera (limpiar filtros, atrás), el cuadro la sigue.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }

  useEffect(() => {
    if (draft === value) return;
    const timer = setTimeout(() => onChange(draft), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, value, onChange]);

  return (
    <Input
      type="search"
      className="h-8 w-48 lg:w-64"
      value={draft}
      placeholder={t("table.search")}
      aria-label={t("table.searchLabel")}
      onChange={(event) => setDraft(event.target.value)}
    />
  );
}

function useOptions(source: Extract<FilterDeclaration, { type: "select" }>["options"]): {
  options: readonly SelectOption[];
  isLoading: boolean;
} {
  // `source` es estable por columna (función o array), así que la llamada a hook es siempre la misma.
  if (typeof source === "function") {
    const { options, isLoading } = source();
    return { options, isLoading: isLoading ?? false };
  }
  return { options: source, isLoading: false };
}

function SelectFilter({
  filter,
  value,
  onChange,
}: {
  filter: Extract<FilterDeclaration, { type: "select" | "boolean" }>;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const loaded = useOptions(filter.type === "select" ? filter.options : []);
  const options =
    filter.type === "boolean"
      ? [
          { value: "true", label: t("table.yes") },
          { value: "false", label: t("table.no") },
        ]
      : loaded.options;

  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
      disabled={loaded.isLoading}
    >
      <SelectTrigger size="sm" className="w-auto min-w-40" aria-label={filter.label}>
        <SelectValue>
          {filter.label}:{" "}
          {options.find((option) => option.value === value)?.label ?? t("table.all")}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>
          {filter.label}: {t("table.all")}
        </SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DateRangeFilter({
  filter,
  value,
  onChange,
}: {
  filter: Extract<FilterDeclaration, { type: "date-range" }>;
  value: { from?: string; to?: string } | undefined;
  onChange: (value: { from?: string; to?: string } | undefined) => void;
}) {
  const { t } = useTranslation();
  const set = (key: "from" | "to", date: string) => {
    const next = { ...value, [key]: date || undefined };
    onChange(next.from || next.to ? next : undefined);
  };

  return (
    <div className="flex items-center gap-1" role="group" aria-label={filter.label}>
      <Input
        type="date"
        className="h-8 w-36"
        aria-label={`${filter.label}: ${t("table.from")}`}
        value={value?.from ?? ""}
        max={value?.to}
        onChange={(event) => set("from", event.target.value)}
      />
      <span className="text-muted-foreground text-sm">–</span>
      <Input
        type="date"
        className="h-8 w-36"
        aria-label={`${filter.label}: ${t("table.to")}`}
        value={value?.to ?? ""}
        min={value?.from}
        onChange={(event) => set("to", event.target.value)}
      />
    </div>
  );
}

interface ToolbarProps<Row> {
  columns: Column<Row, unknown>[];
  params: TableParams;
  onChange: (changes: Partial<Omit<TableParams, "page">>) => void;
  onReset: () => void;
  extra?: React.ReactNode;
}

/** El toolbar sale de `column.meta.filter`: búsqueda global, filtros y menú de columnas visibles. */
export function DataTableToolbar<Row>({
  columns,
  params,
  onChange,
  onReset,
  extra,
}: ToolbarProps<Row>) {
  const { t } = useTranslation();
  const filters = columns.flatMap((column) => {
    const filter = column.columnDef.meta?.filter;
    return filter ? [filter] : [];
  });
  const hasSearch = filters.some((filter) => filter.type === "text");
  const active = params.q !== "" || Object.keys(params.filter).length > 0;

  const setFilter = (field: string, value: FilterValue | undefined) => {
    const next = { ...params.filter };
    if (value === undefined) delete next[field];
    else next[field] = value;
    onChange({ filter: next });
  };

  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {hasSearch ? <SearchBox value={params.q} onChange={(q) => onChange({ q })} /> : null}
        {filters.map((filter) => {
          if (filter.type === "text") return null;
          if (filter.type === "date-range") {
            const value = params.filter[filter.field];
            return (
              <DateRangeFilter
                key={filter.field}
                filter={filter}
                value={typeof value === "object" ? value : undefined}
                onChange={(next) => setFilter(filter.field, next)}
              />
            );
          }
          const value = params.filter[filter.field];
          return (
            <SelectFilter
              key={filter.field}
              filter={filter}
              value={value === undefined ? undefined : String(value)}
              onChange={(next) =>
                setFilter(
                  filter.field,
                  next === undefined
                    ? undefined
                    : filter.type === "boolean"
                      ? next === "true"
                      : next,
                )
              }
            />
          );
        })}
        {active ? (
          <Button variant="ghost" size="sm" onClick={onReset}>
            <X /> {t("table.clearFilters")}
          </Button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {extra}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Columns3 /> {t("table.columns")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {columns
              .filter((column) => column.getCanHide())
              .map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.id}
                  checked={column.getIsVisible()}
                  onCheckedChange={(visible) => column.toggleVisibility(visible)}
                  onSelect={(event) => event.preventDefault()}
                >
                  {column.columnDef.meta?.label ?? column.id}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
