import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  serializeListParams,
  type FilterValue,
  type ListParams,
  type SortCriterion,
} from "@/lib/api/list-params";
import { DEFAULT_PAGE_SIZE, MAX_SORT_CRITERIA, PAGE_SIZES, type ResourceDefinition } from "./types";

/** Los parámetros de la URL que pertenecen a la tabla; el resto (otras pestañas, etc.) no se toca. */
const TABLE_KEYS = /^(page|pageSize|sort|q|filter\[.+)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Parámetros siempre completos: lo que la tabla pide a la API. */
export interface TableParams extends ListParams {
  page: number;
  pageSize: number;
  sort: SortCriterion[];
  q: string;
  filter: Record<string, FilterValue>;
}

export const DEFAULT_PARAMS: TableParams = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  sort: [],
  q: "",
  filter: {},
};

function positiveInt(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= 100_000 ? n : null;
}

/**
 * La URL → parámetros, con la misma forma que la API (`sort=a:desc,b`, `filter[status]=ACTIVE`,
 * `filter[createdAt][from]=…`). Lo que no esté en la lista blanca del recurso o no sea válido se
 * ignora: una URL manipulada no puede producir una petición que la API rechazaría con 400.
 */
export function parseTableParams(
  search: URLSearchParams,
  resource: ResourceDefinition,
): TableParams {
  const page = positiveInt(search.get("page")) ?? 1;
  const requestedSize = positiveInt(search.get("pageSize"));
  const pageSize = PAGE_SIZES.find((size) => size === requestedSize) ?? DEFAULT_PAGE_SIZE;

  const sort: SortCriterion[] = [];
  for (const part of (search.get("sort") ?? "").split(",")) {
    const [field = "", direction] = part.split(":");
    if (!resource.sortable.includes(field) || sort.some((c) => c.field === field)) continue;
    if (direction !== undefined && direction !== "asc" && direction !== "desc") continue;
    if (sort.length < MAX_SORT_CRITERIA) sort.push({ field, direction: direction ?? "asc" });
  }

  const q = resource.search ? (search.get("q") ?? "").trim().slice(0, 100) : "";

  const filter: Record<string, FilterValue> = {};
  for (const [field, kind] of Object.entries(resource.filters)) {
    if (kind === "date-range") {
      const from = search.get(`filter[${field}][from]`);
      const to = search.get(`filter[${field}][to]`);
      const range = {
        ...(from && DATE.test(from) ? { from } : {}),
        ...(to && DATE.test(to) ? { to } : {}),
      };
      if (Object.keys(range).length > 0) filter[field] = range;
    } else {
      const value = search.get(`filter[${field}]`);
      if (value === null || value === "" || value.length > 100) continue;
      if (kind === "boolean") {
        if (value === "true" || value === "false") filter[field] = value === "true";
      } else {
        filter[field] = value;
      }
    }
  }
  return { page, pageSize, sort, q, filter };
}

/** Parámetros → URL, sin los valores por defecto (`page=1`, `pageSize=20`). */
export function tableParamsToSearch(params: TableParams): URLSearchParams {
  const search = serializeListParams({
    ...params,
    page: params.page === 1 ? undefined : params.page,
    pageSize: params.pageSize === DEFAULT_PAGE_SIZE ? undefined : params.pageSize,
  });
  return search;
}

/** Aplica los parámetros de la tabla sobre una URL conservando los demás parámetros. */
export function mergeTableSearch(current: URLSearchParams, params: TableParams): URLSearchParams {
  const next = new URLSearchParams();
  for (const [key, value] of current) if (!TABLE_KEYS.test(key)) next.append(key, value);
  for (const [key, value] of tableParamsToSearch(params)) next.append(key, value);
  return next;
}

export interface TableParamsApi {
  params: TableParams;
  /** Cambia filtros/búsqueda/orden/tamaño: vuelve a la página 1. */
  patch: (changes: Partial<Omit<TableParams, "page">>) => void;
  setPage: (page: number, options?: { replace?: boolean }) => void;
  reset: () => void;
}

/** El estado de la tabla vive en la URL: sobrevive a recargar y se puede compartir. */
export function useTableUrlState(resource: ResourceDefinition): TableParamsApi {
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => parseTableParams(search, resource), [search, resource]);

  const write = useCallback(
    (next: TableParams, replace: boolean) =>
      setSearch((current) => mergeTableSearch(current, next), { replace }),
    [setSearch],
  );

  return {
    params,
    patch: (changes) => write({ ...params, ...changes, page: 1 }, false),
    setPage: (page, options) => write({ ...params, page }, options?.replace ?? false),
    reset: () => write({ ...DEFAULT_PARAMS, pageSize: params.pageSize }, false),
  };
}

/** Ordena por un campo como el menú de cabecera: asc → desc → fuera; hasta 3 criterios. */
export function cycleSort(sort: readonly SortCriterion[], field: string): SortCriterion[] {
  const current = sort.find((criterion) => criterion.field === field);
  if (!current) {
    const added: SortCriterion = { field, direction: "asc" };
    return [...sort, added].slice(-MAX_SORT_CRITERIA);
  }
  if (current.direction !== "desc") {
    return sort.map((c) => (c.field === field ? { field, direction: "desc" as const } : c));
  }
  return sort.filter((c) => c.field !== field);
}
