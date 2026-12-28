import type { RowData } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { SortCriterion } from "@/lib/api/list-params";

/**
 * Tipos de filtro de la v1 (docs/list-contract.md). `text` no es un filtro por columna: es la
 * búsqueda global `q`, que la API aplica a los campos que ella decide.
 */
export type FilterKind = "select" | "boolean" | "date-range";

/**
 * Lo que la API de un recurso admite en sus listados: la lista blanca de `sort` y de `filter[...]`
 * y si entiende `q`. Es la fuente de los tipos de las columnas: un campo que no esté aquí no puede
 * declararse como ordenable ni filtrable.
 */
export interface ResourceDefinition<
  S extends string = string,
  F extends Record<string, FilterKind> = Record<string, FilterKind>,
  Q extends boolean = boolean,
> {
  readonly sortable: readonly S[];
  readonly filters: F;
  readonly search: Q;
}

export interface SelectOption {
  value: string;
  label: string;
}

/** Opciones fijas o un hook que las carga (p. ej. los roles desde `GET /roles`). */
export type OptionsSource =
  readonly SelectOption[] | (() => { options: readonly SelectOption[]; isLoading?: boolean });

/** Lo que el toolbar necesita para dibujar y aplicar un filtro (ya resuelto el nombre del campo). */
export type FilterDeclaration =
  | { type: "text" }
  | { type: "select"; field: string; options: OptionsSource; label: string }
  | { type: "boolean"; field: string; label: string }
  | { type: "date-range"; field: string; label: string };

declare module "@tanstack/react-table" {
  interface TableMeta<TData extends RowData> {
    /**
     * Las acciones de fila viajan por aquí y no dentro de la definición de la columna: así cambiar de
     * identidad (p. ej. un callback nuevo en cada render) no recrea las columnas ni remonta las celdas,
     * lo que cerraría un menú abierto.
     */
    rowActions?: (row: TData) => RowAction[];
  }

  // Los parámetros genéricos deben coincidir con los de react-table aunque no se usen.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Título de la columna (cabecera, menú de columnas, etiqueta del filtro). */
    label: string;
    /** Campo de `sort` de la API que ordena esta columna. */
    sortField?: string;
    filter?: FilterDeclaration;
    /** `false` para que no aparezca en el menú de columnas visibles. */
    hideable?: boolean;
    /** Oculta hasta que la persona la active en el menú de columnas (si ya eligió, manda su elección). */
    defaultHidden?: boolean;
    /** Si devuelve `false` con las filas actuales, la columna ni se ofrece (p. ej. el campo no viene en la API). */
    availableWhen?: (rows: TData[]) => boolean;
  }
}

export interface RowAction {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Por qué está deshabilitada (se ve como tooltip al pasar el ratón). */
  hint?: string;
  /** Estilo destructivo (rojo). */
  destructive?: boolean;
}

export interface BulkContext<Row> {
  rows: Row[];
  /** Deselecciona todo (p. ej. tras una acción masiva). */
  clear: () => void;
}

export type RowActions<Row> = (row: Row) => RowAction[];
export type BulkActions<Row> = (context: BulkContext<Row>) => ReactNode;

export const MAX_SORT_CRITERIA = 3;
export const PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;

export type { SortCriterion };
