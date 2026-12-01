/**
 * Listados: tipos y serializador según docs/list-contract.md.
 *
 *   GET /users?page=1&pageSize=20&sort=createdAt:desc,email:asc&q=ana
 *             &filter[status]=ACTIVE&filter[createdAt][from]=2026-01-01
 */
export type SortDirection = "asc" | "desc";

export interface SortCriterion {
  field: string;
  direction?: SortDirection;
}

/** Valor de un filtro: enum, texto o booleano; o un rango de fechas con `from` y/o `to`. */
export type FilterValue = string | boolean | { from?: string; to?: string };

export interface ListParams {
  /** Entero ≥ 1. */
  page?: number;
  /** De 1 a 100. */
  pageSize?: number;
  /** Hasta 3 criterios, sin campos repetidos. */
  sort?: SortCriterion[];
  /** Búsqueda de texto (máx. 100). */
  q?: string;
  filter?: Record<string, FilterValue | undefined>;
}

export interface ListMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: ListMeta;
}

/**
 * Los parámetros como `URLSearchParams`, con las claves planas del contrato (`filter[status]`).
 * Lo que no se indica no se envía (la API aplica sus valores por defecto); un texto vacío se omite.
 */
export function serializeListParams(params: ListParams = {}): URLSearchParams {
  const search = new URLSearchParams();
  if (params.page !== undefined) search.set("page", String(params.page));
  if (params.pageSize !== undefined) search.set("pageSize", String(params.pageSize));
  if (params.sort && params.sort.length > 0) {
    search.set(
      "sort",
      params.sort
        .map(({ field, direction }) => (direction ? `${field}:${direction}` : field))
        .join(","),
    );
  }
  const q = params.q?.trim();
  if (q) search.set("q", q);

  for (const [field, value] of Object.entries(params.filter ?? {})) {
    if (value === undefined || value === "") continue;
    if (typeof value === "object") {
      if (value.from) search.set(`filter[${field}][from]`, value.from);
      if (value.to) search.set(`filter[${field}][to]`, value.to);
    } else {
      search.set(`filter[${field}]`, String(value));
    }
  }
  return search;
}
