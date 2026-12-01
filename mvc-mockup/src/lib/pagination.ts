/**
 * Contrato común de los listados: lo que se pide (`ListQuery`) y lo que se responde (`Page`). Son tipos y
 * una función pura, sin nada de HTTP: los casos de uso y los repositorios pueden importarlos.
 */

export type SortDirection = "asc" | "desc";

export interface SortCriterion {
  field: string;
  direction: SortDirection;
}

export interface DateRange {
  from?: Date;
  to?: Date;
}

export type FilterValue = string | boolean | DateRange;

/** Una petición de listado ya validada, con la lista blanca aplicada. */
export interface ListQuery {
  /** Página, empezando en 1. */
  page: number;
  pageSize: number;
  sort: SortCriterion[];
  /** Texto a buscar, ya recortado. */
  q: string | undefined;
  filters: Record<string, FilterValue>;
}

export interface ListMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** El sobre de todos los listados. */
export interface Page<T> {
  data: T[];
  meta: ListMeta;
}

/**
 * Arma el sobre. `totalPages` es al menos 1 (una lista vacía tiene una página vacía) y una página más
 * allá del final es válida: devuelve `data` vacío y el `meta` correcto para que el front se ajuste.
 */
export function buildPage<T>(
  data: T[],
  query: Pick<ListQuery, "page" | "pageSize">,
  total: number,
): Page<T> {
  return {
    data,
    meta: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
  };
}
