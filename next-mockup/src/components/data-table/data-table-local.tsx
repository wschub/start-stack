import type { ColumnDef } from "@tanstack/react-table";
import { useMemo, useState, type ReactNode } from "react";
import type { FilterValue, SortCriterion } from "@/lib/api/list-params";
import { DataTableView } from "./data-table-view";
import type { BulkActions, RowActions } from "./types";
import { DEFAULT_PARAMS, type TableParams } from "./url-state";

export interface DataTableLocalProps<Row> {
  tableId: string;
  columns: ColumnDef<Row, unknown>[];
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  rowActions?: RowActions<Row>;
  bulkActions?: BulkActions<Row>;
  toolbarExtra?: ReactNode;
  isLoading?: boolean;
}

type Cell = Record<string, unknown>;

function matchesFilter(value: unknown, filter: FilterValue): boolean {
  if (typeof filter === "object") {
    const day = typeof value === "string" ? value.slice(0, 10) : "";
    return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
  }
  if (Array.isArray(value)) return value.map(String).includes(String(filter));
  return String(value) === String(filter);
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a ?? "").localeCompare(String(b ?? ""));
}

/**
 * La misma tabla con los datos en memoria: orden, búsqueda, filtros y paginación en el cliente, con
 * la misma interfaz y las mismas columnas que `DataTable`. Para listas pequeñas que ya están cargadas.
 * Con `q`, busca en el texto de las columnas que declaran `filter: { type: "text" }`.
 */
export function DataTableLocal<Row>({
  tableId,
  columns,
  rows,
  getRowId,
  rowActions,
  bulkActions,
  toolbarExtra,
  isLoading = false,
}: DataTableLocalProps<Row>) {
  const [params, setParams] = useState<TableParams>(DEFAULT_PARAMS);

  const searchable = useMemo(
    () =>
      columns
        .filter((c) => c.meta?.filter?.type === "text")
        .map((c) => ("accessorKey" in c ? String(c.accessorKey) : "")),
    [columns],
  );

  const { page, total } = useMemo(() => {
    let result = [...rows] as Cell[];
    const q = params.q.trim().toLowerCase();
    if (q) {
      result = result.filter((row) =>
        searchable.some((key) =>
          String(row[key] ?? "")
            .toLowerCase()
            .includes(q),
        ),
      );
    }
    for (const [field, filter] of Object.entries(params.filter)) {
      result = result.filter((row) => matchesFilter(row[field], filter));
    }
    const sorts: SortCriterion[] = params.sort;
    if (sorts.length > 0) {
      result.sort((a, b) => {
        for (const { field, direction } of sorts) {
          const order = compare(a[field], b[field]);
          if (order !== 0) return direction === "desc" ? -order : order;
        }
        return 0;
      });
    }
    const start = (params.page - 1) * params.pageSize;
    return { page: result.slice(start, start + params.pageSize) as Row[], total: result.length };
  }, [rows, params, searchable]);

  const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
  const current = Math.min(params.page, totalPages);

  return (
    <DataTableView
      tableId={tableId}
      columns={columns}
      rows={page}
      meta={{ page: current, pageSize: params.pageSize, total, totalPages }}
      params={{ ...params, page: current }}
      onChange={(changes) => setParams((p) => ({ ...p, ...changes, page: 1 }))}
      onPage={(next) => setParams((p) => ({ ...p, page: next }))}
      onReset={() => setParams((p) => ({ ...DEFAULT_PARAMS, pageSize: p.pageSize }))}
      getRowId={getRowId}
      rowActions={rowActions}
      bulkActions={bulkActions}
      isLoading={isLoading}
      isRefreshing={false}
      toolbarExtra={toolbarExtra}
    />
  );
}
