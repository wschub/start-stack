import { AppError } from "../../entities/errors/app-error.ts";
import type {
  FilterValue,
  ListQuery,
  SortCriterion,
} from "../../use-cases/pagination/pagination.ts";

/** Cómo se interpreta cada filtro permitido. */
export type FilterSpec =
  | { type: "enum"; values: readonly string[] }
  | { type: "boolean" }
  | { type: "string"; max?: number }
  | { type: "date-range" };

/** La lista blanca de un recurso: qué se puede ordenar y filtrar. Todo lo demás es un 400. */
export interface ListSpec {
  sortable: readonly string[];
  defaultSort: readonly SortCriterion[];
  filters: Readonly<Record<string, FilterSpec>>;
  /** `false`: el recurso no tiene campos de texto donde buscar y `q` es un 400. Por defecto, `true`. */
  searchable?: boolean;
}

interface Issue {
  field: string;
  code: string;
}

const MAX_PAGE = 100_000;
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;
const MAX_Q = 100;
const MAX_FILTER_TEXT = 100;
const MAX_SORT_CRITERIA = 3;
const KNOWN = new Set(["page", "pageSize", "sort", "q"]);
const FILTER_KEY = /^filter\[([^\]]+)\](?:\[([^\]]+)\])?$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function integer(value: string, min: number, max: number): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return number >= min && number <= max ? number : undefined;
}

/** Fecha ISO: sin hora vale para todo el día (`from` al inicio, `to` al final). */
function parseDate(value: string, edge: "from" | "to"): Date | undefined {
  if (DATE_ONLY.test(value)) {
    const start = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== value)
      return undefined;
    return edge === "from" ? start : new Date(`${value}T23:59:59.999Z`);
  }
  if (!DATE_TIME.test(value)) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseSort(value: string, spec: ListSpec): SortCriterion[] | undefined {
  const parts = value.split(",");
  if (parts.length > MAX_SORT_CRITERIA) return undefined;
  const criteria: SortCriterion[] = [];
  for (const part of parts) {
    const [field, direction, extra] = part.split(":");
    if (extra !== undefined || field === undefined || !spec.sortable.includes(field))
      return undefined;
    if (direction !== undefined && direction !== "asc" && direction !== "desc") return undefined;
    if (criteria.some((criterion) => criterion.field === field)) return undefined;
    criteria.push({ field, direction: direction ?? "asc" });
  }
  return criteria;
}

/**
 * Valida la consulta de un listado y la convierte en un `ListQuery`. Express 5 no entiende los corchetes
 * (`filter[status]=ACTIVE` llega como la clave plana "filter[status]"), así que se leen aquí. Los errores
 * nombran el campo y el tipo de fallo, nunca el valor.
 */
export function parseListQuery(query: unknown, spec: ListSpec): ListQuery {
  const issues: Issue[] = [];
  const fail = (field: string, code: string) => issues.push({ field, code });
  const result: ListQuery = {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    sort: [...spec.defaultSort],
    q: undefined,
    filters: {},
  };
  const dates = new Map<string, { from?: Date; to?: Date }>();

  const entries = typeof query === "object" && query !== null ? Object.entries(query) : [];
  for (const [key, raw] of entries) {
    const filter = FILTER_KEY.exec(key);
    if (!KNOWN.has(key) && !filter) {
      fail(key, "unrecognized_key");
      continue;
    }
    if (Array.isArray(raw)) {
      fail(key, "duplicate");
      continue;
    }
    if (typeof raw !== "string") {
      fail(key, "invalid_type");
      continue;
    }

    if (filter) {
      const [, name = "", edge] = filter;
      const definition = Object.hasOwn(spec.filters, name) ? spec.filters[name] : undefined;
      if (!definition) {
        fail(key, "unrecognized_key");
        continue;
      }
      if (definition.type === "date-range") {
        if (edge !== "from" && edge !== "to") {
          fail(key, edge === undefined ? "invalid_type" : "unrecognized_key");
          continue;
        }
        const date = parseDate(raw, edge);
        if (!date) {
          fail(key, "invalid_date");
          continue;
        }
        dates.set(name, { ...dates.get(name), [edge]: date });
        continue;
      }
      if (edge !== undefined) {
        fail(key, "unrecognized_key");
        continue;
      }
      const value = parseScalarFilter(raw, definition);
      if (value === undefined) fail(key, "invalid_value");
      else result.filters[name] = value;
      continue;
    }

    switch (key) {
      case "page": {
        const page = integer(raw, 1, MAX_PAGE);
        if (page === undefined) fail(key, "invalid_value");
        else result.page = page;
        break;
      }
      case "pageSize": {
        const pageSize = integer(raw, 1, MAX_PAGE_SIZE);
        if (pageSize === undefined) fail(key, "invalid_value");
        else result.pageSize = pageSize;
        break;
      }
      case "sort": {
        const sort = parseSort(raw, spec);
        if (!sort) fail(key, "invalid_value");
        else result.sort = sort;
        break;
      }
      default: {
        if (spec.searchable === false) {
          fail(key, "unrecognized_key");
          break;
        }
        const text = raw.trim();
        if (text.length > MAX_Q) fail(key, "too_big");
        else result.q = text === "" ? undefined : text;
      }
    }
  }

  for (const [name, range] of dates) {
    if (range.from && range.to && range.from.getTime() > range.to.getTime()) {
      fail(`filter[${name}]`, "invalid_range");
    } else {
      result.filters[name] = range;
    }
  }

  if (issues.length > 0) {
    throw new AppError("validation", { code: "VALIDATION_ERROR", details: { issues } });
  }
  return result;
}

function parseScalarFilter(raw: string, definition: FilterSpec): FilterValue | undefined {
  switch (definition.type) {
    case "enum":
      return definition.values.includes(raw) ? raw : undefined;
    case "boolean":
      return raw === "true" ? true : raw === "false" ? false : undefined;
    case "string": {
      const text = raw.trim();
      return text.length > 0 && text.length <= (definition.max ?? MAX_FILTER_TEXT)
        ? text
        : undefined;
    }
    default:
      return undefined;
  }
}
