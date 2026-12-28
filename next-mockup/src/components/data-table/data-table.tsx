"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useOptimistic, useTransition } from "react";
import type { ListMeta } from "@/lib/api/list-params";
import { DataTableView } from "./data-table-view";
import type { BulkActions, RowActions } from "./types";
import { DEFAULT_PARAMS, mergeTableSearch, type TableParams } from "./url-state";

export interface DataTableProps<Row> {
  /** Identifica la tabla (para recordar las columnas visibles). */
  tableId: string;
  columns: ColumnDef<Row, unknown>[];
  /** La página que ya leyó el servidor, con los parámetros de la dirección. */
  rows: Row[];
  meta: ListMeta;
  params: TableParams;
  getRowId: (row: Row) => string;
  rowActions?: RowActions<Row>;
  bulkActions?: BulkActions<Row>;
  toolbarExtra?: ReactNode;
}

/**
 * Tabla dirigida por el servidor: la página, el orden, la búsqueda y los filtros viven en la dirección, y cada cambio es una
 * navegación. Mientras llega la página nueva se ve la anterior, con los controles ya en su valor nuevo.
 */
export function DataTable<Row>({ params, ...table }: DataTableProps<Row>) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [current, setCurrent] = useOptimistic(params);

  const go = (next: TableParams) =>
    start(() => {
      setCurrent(next);
      const search = mergeTableSearch(new URLSearchParams(window.location.search), next);
      router.push(`${pathname}${search.size > 0 ? `?${search}` : ""}`, { scroll: false });
    });

  return (
    <DataTableView
      {...table}
      params={current}
      // Un filtro, una búsqueda o un orden nuevos vuelven a la página 1.
      onChange={(changes) => go({ ...current, ...changes, page: 1 })}
      onPage={(page) => go({ ...current, page })}
      onReset={() => go({ ...DEFAULT_PARAMS, pageSize: current.pageSize })}
      isLoading={false}
      isRefreshing={pending}
    />
  );
}
