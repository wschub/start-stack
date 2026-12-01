import { describe, expect, it } from "vitest";
import { AppError } from "../../../../src/entities/errors/app-error.ts";
import {
  type ListSpec,
  parseListQuery,
} from "../../../../src/interface-adapters/http/list-query.ts";

const spec: ListSpec = {
  sortable: ["createdAt", "email", "status"],
  defaultSort: [{ field: "email", direction: "asc" }],
  filters: {
    status: { type: "enum", values: ["ACTIVE", "INACTIVE"] },
    role: { type: "string" },
    isSystem: { type: "boolean" },
    createdAt: { type: "date-range" },
  },
};

function issuesOf(query: unknown, listSpec: ListSpec = spec): { field: string; code: string }[] {
  try {
    parseListQuery(query, listSpec);
  } catch (error) {
    if (error instanceof AppError) {
      expect([error.kind, error.code]).toEqual(["validation", "VALIDATION_ERROR"]);
      return (error.details?.issues ?? []) as { field: string; code: string }[];
    }
    throw error;
  }
  throw new Error("parseListQuery no lanzó ningún error");
}

describe("parseListQuery", () => {
  it("sin parámetros devuelve los valores por defecto", () => {
    expect(parseListQuery({}, spec)).toEqual({
      page: 1,
      pageSize: 20,
      sort: [{ field: "email", direction: "asc" }],
      q: undefined,
      filters: {},
    });
  });

  it("lee page, pageSize y q (recortado)", () => {
    const query = parseListQuery({ page: "3", pageSize: "50", q: "  ana " }, spec);

    expect([query.page, query.pageSize, query.q]).toEqual([3, 50, "ana"]);
  });

  it("con searchable: false, q es un 400 (el recurso no tiene dónde buscar)", () => {
    expect(issuesOf({ q: "ana" }, { ...spec, searchable: false })).toEqual([
      { field: "q", code: "unrecognized_key" },
    ]);
    expect(parseListQuery({ page: "2" }, { ...spec, searchable: false }).q).toBeUndefined();
  });

  it("una q vacía cuenta como ausente", () => {
    expect(parseListQuery({ q: "   " }, spec).q).toBeUndefined();
  });

  it.each([
    [{ page: "0" }, "page"],
    [{ page: "-1" }, "page"],
    [{ page: "1.5" }, "page"],
    [{ page: "abc" }, "page"],
    [{ page: "100001" }, "page"],
    [{ pageSize: "0" }, "pageSize"],
    [{ pageSize: "101" }, "pageSize"],
    [{ q: "x".repeat(101) }, "q"],
  ])("rechaza %j (400, campo %s)", (query, field) => {
    expect(issuesOf(query).map((issue) => issue.field)).toEqual([field]);
  });

  describe("sort", () => {
    it("acepta uno o varios criterios, con dirección opcional (asc por defecto)", () => {
      expect(parseListQuery({ sort: "createdAt:desc,email" }, spec).sort).toEqual([
        { field: "createdAt", direction: "desc" },
        { field: "email", direction: "asc" },
      ]);
    });

    it.each([
      "password:asc",
      "createdAt:up",
      "createdAt:desc:x",
      ",",
      "createdAt:desc,createdAt:asc",
      "createdAt,email,status,createdAt",
      "createdAt,email,status,id",
    ])("rechaza el criterio %j", (sort) => {
      expect(issuesOf({ sort }).map((issue) => issue.field)).toEqual(["sort"]);
    });

    it("admite como máximo tres criterios", () => {
      expect(parseListQuery({ sort: "createdAt,email,status" }, spec).sort).toHaveLength(3);
      expect(issuesOf({ sort: "createdAt,email,status,status" })[0]?.field).toBe("sort");
    });
  });

  describe("filtros", () => {
    it("lee los de lista cerrada, de texto y booleanos", () => {
      const query = parseListQuery(
        { "filter[status]": "ACTIVE", "filter[role]": "Soporte", "filter[isSystem]": "false" },
        spec,
      );

      expect(query.filters).toEqual({ status: "ACTIVE", role: "Soporte", isSystem: false });
    });

    it("lee un rango de fechas con from y to", () => {
      const query = parseListQuery(
        {
          "filter[createdAt][from]": "2026-01-01",
          "filter[createdAt][to]": "2026-01-31T10:00:00Z",
        },
        spec,
      );

      expect(query.filters.createdAt).toEqual({
        from: new Date("2026-01-01T00:00:00.000Z"),
        to: new Date("2026-01-31T10:00:00.000Z"),
      });
    });

    it("una fecha `to` sin hora incluye todo ese día", () => {
      const query = parseListQuery({ "filter[createdAt][to]": "2026-01-31" }, spec);

      expect(query.filters.createdAt).toEqual({ to: new Date("2026-01-31T23:59:59.999Z") });
    });

    it.each([
      [{ "filter[status]": "BANEADO" }, "filter[status]"],
      [{ "filter[isSystem]": "yes" }, "filter[isSystem]"],
      [{ "filter[role]": "x".repeat(101) }, "filter[role]"],
      [{ "filter[createdAt][from]": "ayer" }, "filter[createdAt][from]"],
      [{ "filter[createdAt][from]": "2026-02-30" }, "filter[createdAt][from]"],
      [{ "filter[password]": "x" }, "filter[password]"],
      [{ "filter[status][from]": "x" }, "filter[status][from]"],
      [{ "filter[createdAt]": "2026-01-01" }, "filter[createdAt]"],
      [{ "filter[createdAt][between]": "x" }, "filter[createdAt][between]"],
      [{ "filter[__proto__]": "x" }, "filter[__proto__]"],
    ])("rechaza %j", (query, field) => {
      expect(issuesOf(query).map((issue) => issue.field)).toEqual([field]);
    });

    it("rechaza un rango invertido", () => {
      expect(
        issuesOf({
          "filter[createdAt][from]": "2026-02-01",
          "filter[createdAt][to]": "2026-01-01",
        }).map((issue) => issue.field),
      ).toEqual(["filter[createdAt]"]);
    });
  });

  it("rechaza parámetros desconocidos y los nombra", () => {
    expect(issuesOf({ search: "ana", foo: "1" })).toEqual([
      { field: "search", code: "unrecognized_key" },
      { field: "foo", code: "unrecognized_key" },
    ]);
  });

  it("rechaza un parámetro repetido (?page=1&page=2) y los objetos anidados de qs", () => {
    expect(issuesOf({ page: ["1", "2"] })).toEqual([{ field: "page", code: "duplicate" }]);
    expect(issuesOf({ filter: { status: "ACTIVE" } })).toEqual([
      { field: "filter", code: "unrecognized_key" },
    ]);
  });

  it("informa todos los problemas a la vez, sin incluir los valores", () => {
    const issues = issuesOf({ page: "0", sort: "nada", "filter[status]": "X" });

    expect(issues.map((issue) => issue.field).sort()).toEqual(["filter[status]", "page", "sort"]);
    expect(JSON.stringify(issues)).not.toMatch(/nada|"X"/);
  });

  it("acepta una consulta sin prototipo o con propiedades heredadas sin romperse", () => {
    const query = Object.create(null) as Record<string, string>;
    query.page = "2";

    expect(parseListQuery(query, spec).page).toBe(2);
  });
});
