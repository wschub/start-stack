import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { ResourceDefinition } from "./types";
import { DEFAULT_PARAMS, mergeTableSearch, parseTableParams, type TableParams } from "./url-state";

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
