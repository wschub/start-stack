import { createColumns, defineResource } from "@/components/data-table";
import type { Product } from "../msw/products";

/** Lo que la API de productos de ejemplo admite (igual que `productsSpec` de MSW). */
export const productsResource = defineResource({
  sortable: ["name", "price", "createdAt", "category"],
  filters: { category: "select", inStock: "boolean", createdAt: "date-range" },
  search: true,
});

const col = createColumns<Product>()(productsResource);

export const productColumns = [
  col.text("name", { label: "Nombre", sortable: true, filter: { type: "text" } }),
  col.badge("category", {
    label: "Categoría",
    sortable: true,
    filter: {
      type: "select",
      options: [
        { value: "A", label: "Categoría A" },
        { value: "B", label: "Categoría B" },
        { value: "C", label: "Categoría C" },
      ],
    },
  }),
  col.number("price", { label: "Precio", sortable: true }),
  col.boolean("inStock", { label: "En stock", filter: { type: "boolean" } }),
  col.date("createdAt", { label: "Creado", sortable: true, filter: { type: "date-range" } }),
];
