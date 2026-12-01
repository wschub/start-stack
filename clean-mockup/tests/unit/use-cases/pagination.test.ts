import { describe, expect, it } from "vitest";
import { buildPage } from "../../../src/use-cases/pagination/pagination.ts";

describe("buildPage", () => {
  it("arma el sobre { data, meta } con el total de páginas", () => {
    expect(buildPage(["a", "b"], { page: 2, pageSize: 2 }, 5)).toEqual({
      data: ["a", "b"],
      meta: { page: 2, pageSize: 2, total: 5, totalPages: 3 },
    });
  });

  it("una página exacta no suma otra", () => {
    expect(buildPage([], { page: 1, pageSize: 10 }, 20).meta.totalPages).toBe(2);
  });

  it("sin resultados hay una página (vacía), no cero", () => {
    expect(buildPage([], { page: 1, pageSize: 20 }, 0).meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 0,
      totalPages: 1,
    });
  });

  it("una página más allá del final devuelve data vacío y el meta correcto (el front se ajusta)", () => {
    expect(buildPage([], { page: 9, pageSize: 10 }, 25)).toEqual({
      data: [],
      meta: { page: 9, pageSize: 10, total: 25, totalPages: 3 },
    });
  });
});
