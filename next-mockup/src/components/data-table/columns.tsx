import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { BadgeCell, BooleanCell, DateCell, NumberCell, TextCell, type BadgeStyle } from "./cells";
import type { FilterDeclaration, FilterKind, OptionsSource, ResourceDefinition } from "./types";

type Filters = Record<string, FilterKind>;

/** Las claves de `filters` de un tipo concreto. */
type KeysOfKind<F extends Filters, Kind extends FilterKind> = {
  [P in keyof F]: F[P] extends Kind ? P : never;
}[keyof F] &
  string;

/** Si la columna se llama como un campo filtrable de ese tipo, `field` es opcional; si no, obligatorio. */
type FieldFor<K extends string, F extends Filters, Kind extends FilterKind> = [
  KeysOfKind<F, Kind>,
] extends [never]
  ? never
  : K extends KeysOfKind<F, Kind>
    ? { field?: KeysOfKind<F, Kind> }
    : { field: KeysOfKind<F, Kind> };

export type FilterOption<K extends string, F extends Filters, Q extends boolean> =
  | (Q extends true ? { type: "text" } : never)
  | ({ type: "select"; options: OptionsSource; label?: string } & FieldFor<K, F, "select">)
  | ({ type: "boolean"; label?: string } & FieldFor<K, F, "boolean">)
  | ({ type: "date-range"; label?: string } & FieldFor<K, F, "date-range">);

/** Ordenable: por la propia clave si está en la lista blanca, o por `sortBy` (otro campo de la lista). */
type SortOptions<K extends string, S extends string> = K extends S
  ? { sortable?: boolean; sortBy?: S }
  : { sortable?: false; sortBy?: S };

export type ColumnOptions<
  K extends string,
  S extends string,
  F extends Filters,
  Q extends boolean,
> = {
  label: string;
  /** `false` para sacarla del menú de columnas visibles. */
  hideable?: boolean;
  filter?: FilterOption<K, F, Q>;
} & SortOptions<K, S>;

function build<Row, K extends string>(
  key: K,
  options: {
    label: string;
    hideable?: boolean;
    sortable?: boolean;
    sortBy?: string;
    filter?: { type: string; field?: string; options?: OptionsSource; label?: string };
  },
  cell: (value: unknown) => React.ReactNode,
): ColumnDef<Row, unknown> {
  const sortField = options.sortBy ?? (options.sortable ? key : undefined);
  const raw = options.filter;
  const filter: FilterDeclaration | undefined = !raw
    ? undefined
    : raw.type === "text"
      ? { type: "text" }
      : raw.type === "select"
        ? {
            type: "select",
            field: raw.field ?? key,
            options: raw.options ?? [],
            label: raw.label ?? options.label,
          }
        : {
            type: raw.type as "boolean" | "date-range",
            field: raw.field ?? key,
            label: raw.label ?? options.label,
          };

  return {
    id: key,
    accessorKey: key,
    header: options.label,
    cell: ({ getValue }) => cell(getValue()),
    enableSorting: sortField !== undefined,
    enableHiding: options.hideable !== false,
    meta: { label: options.label, sortField, filter, hideable: options.hideable },
  };
}

/**
 * Los helpers de columnas de un recurso. Devuelven `ColumnDef` estándar de TanStack Table, con
 * `{ label, sortable, filter }` y los tipos atados a la lista blanca del recurso:
 *
 *   const col = createColumns<Product>()(productsResource);
 *   col.text("name", { label: "Nombre", sortable: true, filter: { type: "text" } });
 *   col.text("secret", { label: "…", sortable: true });  // ← error de tipos: «secret» no es ordenable
 */
export function createColumns<Row>() {
  return function forResource<S extends string, F extends Filters, Q extends boolean>(
    resource: ResourceDefinition<S, F, Q>,
  ) {
    void resource; // Solo aporta los tipos; en ejecución la lista blanca la aplica el backend.
    type Opts<K extends string> = ColumnOptions<K, S, F, Q>;
    type Key = keyof Row & string;

    return {
      text: <K extends Key>(key: K, options: Opts<K>) =>
        build<Row, K>(key, options, (value) => <TextCell value={value} />),

      /** Uno o varios valores como badges (roles, estado…). */
      badge: <K extends Key>(key: K, options: Opts<K> & { style?: BadgeStyle }) =>
        build<Row, K>(key, options, (value) => <BadgeCell value={value} style={options.style} />),

      date: <K extends Key>(key: K, options: Opts<K> & { withTime?: boolean }) =>
        build<Row, K>(key, options, (value) => (
          <DateCell value={value} withTime={options.withTime} />
        )),

      number: <K extends Key>(key: K, options: Opts<K> & { format?: Intl.NumberFormatOptions }) =>
        build<Row, K>(key, options, (value) => (
          <NumberCell value={value} options={options.format} />
        )),

      /**
       * Columna calculada (p. ej. nombre + apellido). Puede ordenar por un campo de la lista blanca
       * con `sortBy`; no tiene filtro propio.
       */
      custom: (
        id: string,
        options: {
          label: string;
          sortBy?: S;
          hideable?: boolean;
          defaultHidden?: boolean;
          availableWhen?: (rows: Row[]) => boolean;
          render: (row: Row) => ReactNode;
        },
      ): ColumnDef<Row, unknown> => ({
        id,
        header: options.label,
        cell: ({ row }) => options.render(row.original),
        enableSorting: options.sortBy !== undefined,
        enableHiding: options.hideable !== false,
        meta: {
          label: options.label,
          sortField: options.sortBy,
          hideable: options.hideable,
          defaultHidden: options.defaultHidden,
          availableWhen: options.availableWhen,
        },
      }),

      boolean: <K extends Key>(key: K, options: Opts<K>) =>
        build<Row, K>(key, options, (value) => <BooleanCell value={value} />),
    };
  };
}
