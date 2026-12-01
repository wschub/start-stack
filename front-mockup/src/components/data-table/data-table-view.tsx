import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type VisibilityState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, MoreHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ListMeta, SortCriterion } from "@/lib/api/list-params";
import { DataTablePagination } from "./pagination";
import { DataTableToolbar } from "./toolbar";
import { cycleSort, type TableParams } from "./url-state";
import type { BulkActions, RowActions } from "./types";

const SELECT = "__select__";
const ACTIONS = "__actions__";
const SKELETON_ROWS = 5;

function readVisibility(key: string): VisibilityState {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as VisibilityState) : {};
  } catch {
    return {};
  }
}

function SortHeader({
  label,
  field,
  sort,
  onSort,
}: {
  label: string;
  field: string;
  sort: readonly SortCriterion[];
  onSort: (sort: SortCriterion[]) => void;
}) {
  const { t } = useTranslation();
  const index = sort.findIndex((criterion) => criterion.field === field);
  const current = sort[index];
  const Icon = !current ? ChevronsUpDown : current.direction === "desc" ? ArrowDown : ArrowUp;
  const state = current
    ? ` (${current.direction === "desc" ? t("table.sortDesc") : t("table.sortAsc")})`
    : "";

  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-3 h-8"
      aria-label={`${t("table.sortBy", { column: label })}${state}`}
      onClick={() => onSort(cycleSort(sort, field))}
    >
      {label}
      <Icon aria-hidden />
      {sort.length > 1 && index >= 0 ? (
        <span className="text-muted-foreground text-xs">{index + 1}</span>
      ) : null}
    </Button>
  );
}

export interface DataTableViewProps<Row> {
  tableId: string;
  columns: ColumnDef<Row, unknown>[];
  rows: Row[];
  meta: ListMeta | undefined;
  params: TableParams;
  onChange: (changes: Partial<Omit<TableParams, "page">>) => void;
  onPage: (page: number) => void;
  onReset: () => void;
  getRowId: (row: Row) => string;
  rowActions?: RowActions<Row>;
  bulkActions?: BulkActions<Row>;
  /** Primera carga, sin datos todavía. */
  isLoading: boolean;
  /** Recargando (cambio de página o filtro) con los datos anteriores a la vista. */
  isRefreshing: boolean;
  error?: unknown;
  onRetry?: () => void;
  toolbarExtra?: ReactNode;
}

/**
 * La tabla y su interfaz, sin saber de dónde vienen los datos: la comparten `DataTable` (servidor) y
 * `DataTableLocal`. Todo es «manual»: la paginación, el orden y los filtros los decide quien da los datos.
 */
export function DataTableView<Row>({
  tableId,
  columns,
  rows,
  meta,
  params,
  onChange,
  onPage,
  onReset,
  getRowId,
  rowActions,
  bulkActions,
  isLoading,
  isRefreshing,
  error,
  onRetry,
  toolbarExtra,
}: DataTableViewProps<Row>) {
  const { t } = useTranslation();
  const visibilityKey = `table:${tableId}:columns`;
  const [visibility, setVisibility] = useState<VisibilityState>(() =>
    readVisibility(visibilityKey),
  );
  const [selection, setSelection] = useState<RowSelectionState>({});

  // La selección vale para la página que se ve: cambiar de página, orden o filtro la vacía.
  const paramsKey = JSON.stringify(params);
  useEffect(() => setSelection({}), [paramsKey]);
  // Si una fila desaparece (p. ej. tras cambiar su estado), deja de estar seleccionada.
  useEffect(() => {
    setSelection((current) => {
      const ids = new Set(rows.map(getRowId));
      const kept = Object.keys(current).filter((id) => ids.has(id));
      return kept.length === Object.keys(current).length
        ? current
        : Object.fromEntries(kept.map((id) => [id, true]));
    });
  }, [rows, getRowId]);

  const allColumns = useMemo<ColumnDef<Row, unknown>[]>(() => {
    const select: ColumnDef<Row, unknown> = {
      id: SELECT,
      enableHiding: false,
      header: ({ table }) => (
        <Checkbox
          aria-label={t("table.selectAll")}
          checked={
            table.getIsAllRowsSelected() ||
            (table.getIsSomeRowsSelected() ? "indeterminate" : false)
          }
          onCheckedChange={(checked) => table.toggleAllRowsSelected(checked === true)}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          aria-label={t("table.selectRow")}
          checked={row.getIsSelected()}
          onCheckedChange={(checked) => row.toggleSelected(checked === true)}
        />
      ),
    };
    const actions: ColumnDef<Row, unknown> = {
      id: ACTIONS,
      enableHiding: false,
      header: () => <span className="sr-only">{t("table.actions")}</span>,
      cell: ({ row }) => {
        const items = rowActions?.(row.original) ?? [];
        if (items.length === 0) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t("table.rowActions")}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {items.map((item) => (
                <DropdownMenuItem
                  key={item.label}
                  disabled={item.disabled}
                  variant={item.destructive ? "destructive" : "default"}
                  onSelect={item.onSelect}
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    };
    return [...(bulkActions ? [select] : []), ...columns, ...(rowActions ? [actions] : [])];
  }, [columns, rowActions, bulkActions, t]);

  // Aviso conocido de React Compiler con TanStack Table; la aplicación no usa el compilador.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns: allColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => getRowId(row),
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    pageCount: meta?.totalPages ?? 1,
    enableRowSelection: bulkActions !== undefined,
    state: {
      pagination: { pageIndex: params.page - 1, pageSize: params.pageSize },
      sorting: params.sort.map((c) => ({ id: c.field, desc: c.direction === "desc" })),
      rowSelection: selection,
      columnVisibility: visibility,
    },
    onRowSelectionChange: setSelection,
    onColumnVisibilityChange: (updater) => {
      setVisibility((current) => {
        const next = typeof updater === "function" ? updater(current) : updater;
        try {
          localStorage.setItem(visibilityKey, JSON.stringify(next));
        } catch {
          // Sin almacenamiento (modo privado): la elección dura lo que dure la página.
        }
        return next;
      });
    },
  });

  const selectedRows = table.getSelectedRowModel().rows.map((row) => row.original);
  const visibleColumns = table.getVisibleLeafColumns().length;

  return (
    <div className="flex flex-col gap-3">
      <DataTableToolbar
        columns={table.getAllLeafColumns()}
        params={params}
        onChange={onChange}
        onReset={onReset}
        extra={toolbarExtra}
      />

      {bulkActions && selectedRows.length > 0 ? (
        <div
          className="bg-muted flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-sm"
          role="region"
          aria-label={t("table.selected", { count: selectedRows.length })}
        >
          <span className="font-medium">{t("table.selected", { count: selectedRows.length })}</span>
          {bulkActions({ rows: selectedRows, clear: () => setSelection({}) })}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSelection({})}>
            <X /> {t("table.clearSelection")}
          </Button>
        </div>
      ) : null}

      <div className="rounded-md border">
        <Table aria-busy={isLoading || isRefreshing}>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const column = header.column;
                  const field = column.columnDef.meta?.sortField;
                  const current = field ? params.sort.find((c) => c.field === field) : undefined;
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={
                        current
                          ? current.direction === "desc"
                            ? "descending"
                            : "ascending"
                          : undefined
                      }
                    >
                      {header.isPlaceholder ? null : field ? (
                        <SortHeader
                          label={column.columnDef.meta?.label ?? column.id}
                          field={field}
                          sort={params.sort}
                          onSort={(sort) => onChange({ sort })}
                        />
                      ) : (
                        flexRender(column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className={isRefreshing ? "opacity-60 transition-opacity" : undefined}>
            {isLoading ? (
              Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <TableRow key={index}>
                  <TableCell colSpan={visibleColumns}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : error ? (
              <TableRow>
                <TableCell colSpan={visibleColumns} className="py-8 text-center">
                  <p role="alert" className="text-destructive mb-2 text-sm">
                    {t("table.loadError")}
                  </p>
                  {onRetry ? (
                    <Button variant="outline" size="sm" onClick={onRetry}>
                      {t("table.retry")}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={visibleColumns}
                  className="text-muted-foreground h-24 text-center"
                >
                  {t("table.noResults")}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <DataTablePagination
        page={params.page}
        pageSize={params.pageSize}
        totalPages={meta?.totalPages ?? 1}
        total={meta?.total ?? 0}
        onPage={onPage}
        onPageSize={(pageSize) => onChange({ pageSize })}
      />
    </div>
  );
}
