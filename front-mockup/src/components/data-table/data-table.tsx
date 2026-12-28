import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useEffect, type ReactNode } from "react";
import { useApi } from "@/app/hooks";
import type { ListParams } from "@/lib/api/list-params";
import { DataTableView } from "./data-table-view";
import type { BulkActions, ResourceDefinition, RowActions } from "./types";
import { useTableUrlState } from "./use-table-url-state";

export interface DataTableProps<Row> {
  /** Identifica la tabla (para recordar las columnas visibles). */
  tableId: string;
  /** Lo que la API admite del recurso: valida lo que llega por la URL. */
  resource: ResourceDefinition;
  /** Ruta del listado, p. ej. `/users`. */
  path: string;
  /** La clave de caché de una página; debe incluir los parámetros (`["users", "list", params]`). */
  queryKey: (params: ListParams) => QueryKey;
  columns: ColumnDef<Row, unknown>[];
  getRowId: (row: Row) => string;
  rowActions?: RowActions<Row>;
  bulkActions?: BulkActions<Row>;
  toolbarExtra?: ReactNode;
}

/**
 * Tabla dirigida por el servidor: la página, el orden, la búsqueda y los filtros viven en la URL y
 * cada cambio es una petición al listado (docs/list-contract.md). Mientras llega la página nueva se
 * ve la anterior, la siguiente se precarga y, si la página pedida queda fuera de rango, se ajusta.
 */
export function DataTable<Row>({
  tableId,
  resource,
  path,
  queryKey,
  columns,
  getRowId,
  rowActions,
  bulkActions,
  toolbarExtra,
}: DataTableProps<Row>) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { params, patch, setPage, reset } = useTableUrlState(resource);

  const fetchPage = (pageParams: ListParams) => ({
    queryKey: queryKey(pageParams),
    queryFn: ({ signal }: { signal?: AbortSignal }) => api.list<Row>(path, pageParams, signal),
  });

  const query = useQuery({ ...fetchPage(params), placeholderData: keepPreviousData });
  const meta = query.data?.meta;
  const settled = query.data !== undefined && !query.isPlaceholderData;

  // Precarga la página siguiente.
  useEffect(() => {
    if (!settled || !meta || params.page >= meta.totalPages) return;
    void queryClient.prefetchQuery(fetchPage({ ...params, page: params.page + 1 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- depende de los datos y de la página
  }, [settled, meta?.totalPages, params.page, JSON.stringify(params)]);

  // La API contesta 200 con `data: []` si la página queda fuera de rango (p. ej. tras borrar o filtrar).
  useEffect(() => {
    if (settled && meta && params.page > meta.totalPages)
      setPage(meta.totalPages, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, meta?.totalPages, params.page]);

  return (
    <DataTableView
      tableId={tableId}
      columns={columns}
      rows={query.data?.data ?? EMPTY}
      meta={meta}
      params={params}
      onChange={patch}
      onPage={(page) => setPage(page)}
      onReset={reset}
      getRowId={getRowId}
      rowActions={rowActions}
      bulkActions={bulkActions}
      isLoading={query.isPending}
      isRefreshing={query.isFetching && query.data !== undefined}
      error={query.isError && query.data === undefined ? query.error : undefined}
      onRetry={() => void query.refetch()}
      toolbarExtra={toolbarExtra}
    />
  );
}

const EMPTY: never[] = [];
