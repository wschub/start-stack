/**
 * Motor de listados de la API simulada, fiel a docs/list-contract.md: page, pageSize, sort (hasta 3
 * criterios, sin repetidos, solo campos de la lista blanca), q, filter[campo], filter[campo][from|to] y
 * el `meta` con `totalPages`. Cualquier otra cosa es un 400 con `errors[{ field, code }]`.
 */
import { HttpResponse } from "msw";

export interface ListSpec<T> {
  sort: readonly (keyof T & string)[];
  /** Campos en los que busca `q`. */
  search: readonly (keyof T & string)[];
  filters: Record<
    string,
    {
      kind: "enum" | "string" | "boolean" | "date-range";
      field: keyof T & string;
      values?: readonly string[];
      /** Para filtros que no son una igualdad con el campo (p. ej. «el rol está en roles»). */
      match?: (row: T, value: string) => boolean;
    }
  >;
  /** Campo de desempate (estable). */
  id: keyof T & string;
}

const bad = (errors: { field: string; code: string }[]) =>
  HttpResponse.json(
    {
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      code: "VALIDATION_ERROR",
      detail: "Invalid",
      errors,
    },
    { status: 400, headers: { "Content-Type": "application/problem+json" } },
  );

const KNOWN = /^(page|pageSize|sort|q|filter\[[^\]]+\](\[(from|to)\])?)$/;

export function runList<T extends object>(items: readonly T[], url: URL, spec: ListSpec<T>) {
  const p = url.searchParams;
  const errors: { field: string; code: string }[] = [];
  for (const key of new Set(p.keys())) {
    if (!KNOWN.test(key)) errors.push({ field: key, code: "unrecognized_key" });
    else if (p.getAll(key).length > 1) errors.push({ field: key, code: "duplicate" });
  }

  const page = Number(p.get("page") ?? 1);
  const pageSize = Number(p.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1) errors.push({ field: "page", code: "invalid_value" });
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    errors.push({ field: "pageSize", code: "invalid_value" });
  }

  const sorts: { field: keyof T & string; dir: 1 | -1 }[] = [];
  const sortParam = p.get("sort");
  if (sortParam) {
    for (const part of sortParam.split(",")) {
      const [field = "", dir = "asc"] = part.split(":");
      if (
        !(spec.sort as readonly string[]).includes(field) ||
        sorts.some((s) => s.field === field) ||
        (dir !== "asc" && dir !== "desc")
      ) {
        errors.push({ field: "sort", code: "invalid_value" });
      } else sorts.push({ field: field as keyof T & string, dir: dir === "asc" ? 1 : -1 });
    }
    if (sorts.length > 3) errors.push({ field: "sort", code: "too_big" });
  }

  let rows = [...items];
  for (const [name, def] of Object.entries(spec.filters)) {
    if (def.kind === "date-range") {
      const from = p.get(`filter[${name}][from]`);
      const to = p.get(`filter[${name}][to]`);
      for (const [label, value] of [
        ["from", from],
        ["to", to],
      ] as const) {
        if (value !== null && !/^\d{4}-\d{2}-\d{2}$/.test(value))
          errors.push({ field: `filter[${name}][${label}]`, code: "invalid_value" });
      }
      if (from && to && from > to) errors.push({ field: `filter[${name}]`, code: "invalid_range" });
      rows = rows.filter((row) => {
        const day = String((row as Record<string, unknown>)[def.field]).slice(0, 10);
        return (!from || day >= from) && (!to || day <= to);
      });
      continue;
    }
    const value = p.get(`filter[${name}]`);
    if (value === null) continue;
    if (def.kind === "enum" && def.values && !def.values.includes(value))
      errors.push({ field: `filter[${name}]`, code: "invalid_value" });
    if (def.kind === "boolean" && value !== "true" && value !== "false")
      errors.push({ field: `filter[${name}]`, code: "invalid_value" });
    rows = rows.filter((row) =>
      def.match
        ? def.match(row, value)
        : String((row as Record<string, unknown>)[def.field]) === value,
    );
  }
  if (errors.length > 0) return bad(errors);

  const q = p.get("q")?.toLowerCase();
  if (q)
    rows = rows.filter((row) =>
      spec.search.some((f) =>
        String((row as Record<string, unknown>)[f])
          .toLowerCase()
          .includes(q),
      ),
    );

  rows.sort((a, b) => {
    for (const { field, dir } of sorts) {
      const x = (a as Record<string, unknown>)[field];
      const y = (b as Record<string, unknown>)[field];
      const order =
        typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      if (order !== 0) return order * dir;
    }
    return String((a as Record<string, unknown>)[spec.id]).localeCompare(
      String((b as Record<string, unknown>)[spec.id]),
    );
  });

  const total = rows.length;
  return HttpResponse.json({
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
}
