import { describe, expect, it } from "vitest";
import {
  cycleSort,
  mergeTableSearch,
  parseTableParams,
  tableParamsToSearch,
} from "@/components/data-table";
import { productsResource } from "./products-columns";

const parse = (query: string) => parseTableParams(new URLSearchParams(query), productsResource);

describe("estado de la tabla en la URL", () => {
  it("sin parámetros, los valores por defecto", () => {
    expect(parse("")).toEqual({ page: 1, pageSize: 20, sort: [], q: "", filter: {} });
  });

  it("lee page, pageSize, sort, q y filtros con la forma de la API", () => {
    expect(
      parse(
        "page=3&pageSize=50&sort=price:desc,name&q=%20caja%20&filter[category]=B&filter[inStock]=true&filter[createdAt][from]=2026-01-05&filter[createdAt][to]=2026-01-20",
      ),
    ).toEqual({
      page: 3,
      pageSize: 50,
      sort: [
        { field: "price", direction: "desc" },
        { field: "name", direction: "asc" },
      ],
      q: "caja",
      filter: { category: "B", inStock: true, createdAt: { from: "2026-01-05", to: "2026-01-20" } },
    });
  });

  it("ignora lo que la API rechazaría: campos fuera de la lista blanca, valores inválidos y repetidos", () => {
    const params = parse(
      "page=0&pageSize=7&sort=secret:asc,name:sideways,price:desc,price:asc&filter[secret]=x&filter[inStock]=maybe&filter[createdAt][from]=ayer",
    );

    expect(params).toEqual({
      page: 1,
      pageSize: 20,
      sort: [{ field: "price", direction: "desc" }],
      q: "",
      filter: {},
    });
  });

  it("admite como máximo 3 criterios de orden, como el backend", () => {
    expect(parse("sort=name,price,createdAt,category").sort.map((c) => c.field)).toEqual([
      "name",
      "price",
      "createdAt",
    ]);
  });

  it("al escribir, omite los valores por defecto y conserva los demás parámetros de la URL", () => {
    const params = parse("page=2&q=a&tab=info");
    const next = mergeTableSearch(new URLSearchParams("tab=info&page=2&q=a"), {
      ...params,
      page: 1,
      sort: [{ field: "name", direction: "desc" }],
    });

    expect(decodeURIComponent(next.toString())).toBe("tab=info&sort=name:desc&q=a");
    expect(tableParamsToSearch(parse("")).toString()).toBe("");
  });

  it("cycleSort: asc → desc → fuera, y al pasar de 3 criterios se descarta el más antiguo", () => {
    let sort = cycleSort([], "name");
    expect(sort).toEqual([{ field: "name", direction: "asc" }]);
    sort = cycleSort(sort, "name");
    expect(sort).toEqual([{ field: "name", direction: "desc" }]);
    expect(cycleSort(sort, "name")).toEqual([]);

    const four = ["a", "b", "c", "d"].reduce(cycleSort, [] as ReturnType<typeof cycleSort>);
    expect(four.map((c) => c.field)).toEqual(["b", "c", "d"]);
  });
});
