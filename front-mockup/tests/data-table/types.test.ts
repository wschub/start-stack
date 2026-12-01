import { describe, expect, it } from "vitest";
import { createColumns, defineResource } from "@/components/data-table";
import type { Product } from "../msw/products";

const resource = defineResource({
  sortable: ["name", "price"],
  filters: { category: "select", inStock: "boolean" },
  search: false,
});
const col = createColumns<Product>()(resource);

/**
 * Estas pruebas son de COMPILACIÓN: `npm run typecheck` (y `verify`) falla si una línea marcada con
 * @ts-expect-error deja de dar error, es decir, si la lista blanca deja de estar tipada.
 */
describe("la lista blanca del recurso está tipada", () => {
  it("admite lo declarado", () => {
    const columns = [
      col.text("name", { label: "Nombre", sortable: true }),
      col.number("price", { label: "Precio", sortable: true }),
      col.boolean("inStock", { label: "Stock", filter: { type: "boolean" } }),
      col.badge("category", { label: "Cat", filter: { type: "select", options: [] } }),
      // Una columna calculada puede ordenar por otro campo permitido.
      col.text("id", { label: "Id", sortBy: "name" }),
    ];

    expect(columns.map((c) => c.meta?.sortField)).toEqual([
      "name",
      "price",
      undefined,
      undefined,
      "name",
    ]);
  });

  it("rechaza ordenar por un campo que la API no admite", () => {
    // @ts-expect-error `category` no está en la lista blanca de `sort` de este recurso
    col.text("category", { label: "x", sortable: true });
    // @ts-expect-error `bogus` no está en la lista blanca de `sort`
    col.text("name", { label: "x", sortBy: "bogus" });
    expect(true).toBe(true);
  });

  it("rechaza filtrar por campos o tipos que la API no admite", () => {
    // @ts-expect-error `price` no es un campo filtrable de tipo select
    col.number("price", { label: "x", filter: { type: "select", options: [] } });
    // @ts-expect-error el recurso no tiene filtro `date-range`
    col.date("createdAt", { label: "x", filter: { type: "date-range" } });
    // @ts-expect-error `search` es false: la API no entiende `q`
    col.text("name", { label: "x", filter: { type: "text" } });
    // @ts-expect-error `field` apunta a un filtro que no existe
    col.badge("category", { label: "x", filter: { type: "select", field: "nope", options: [] } });
    expect(true).toBe(true);
  });

  it("no hay filtro de rango numérico en la v1", () => {
    // @ts-expect-error `number-range` no existe
    col.number("price", { label: "x", filter: { type: "number-range" } });
    expect(true).toBe(true);
  });
});
