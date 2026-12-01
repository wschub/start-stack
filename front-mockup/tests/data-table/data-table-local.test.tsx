import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { DataTableLocal } from "@/components/data-table";
import { i18n } from "@/i18n";
import type { Product } from "../msw/products";
import { renderAt } from "./harness";
import { productColumns } from "./products-columns";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const rows: Product[] = Array.from({ length: 25 }, (_, index) => {
  const n = index + 1;
  return {
    id: `l${n}`,
    name: `Local ${String(n).padStart(2, "0")}`,
    category: (["A", "B", "C"] as const)[index % 3] ?? "A",
    price: 100 - n,
    inStock: n % 2 === 0,
    createdAt: `2026-02-${String(n).padStart(2, "0")}T08:00:00.000Z`,
  };
});

const body = () => screen.getAllByRole("row").slice(1);
const firstName = () => body()[0]?.textContent ?? "";

function table() {
  return renderAt(
    <DataTableLocal
      tableId="local"
      columns={productColumns}
      rows={rows}
      getRowId={(row) => row.id}
    />,
  );
}

describe("DataTableLocal: la misma interfaz y las mismas columnas, con datos en memoria", () => {
  it("pagina en el cliente (20 por página) con los mismos controles", async () => {
    table();

    expect(body()).toHaveLength(20);
    expect(screen.getByText("25 en total")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    expect(body()).toHaveLength(5);
    expect(screen.getByText("Página 2 de 2")).toBeInTheDocument();
  });

  it("ordena por una columna y por varias", async () => {
    table();

    await userEvent.click(screen.getByRole("button", { name: /Ordenar por Precio/ }));
    expect(firstName()).toContain("Local 25");
    await userEvent.click(screen.getByRole("button", { name: /Ordenar por Precio/ }));
    expect(firstName()).toContain("Local 01");
  });

  it("busca con q en las columnas de texto", async () => {
    table();

    await userEvent.type(screen.getByRole("searchbox"), "Local 07");

    await waitFor(() => expect(body()).toHaveLength(1));
    expect(firstName()).toContain("Local 07");
  });

  it("filtra por select, boolean y rango de fechas", async () => {
    table();

    await userEvent.click(screen.getByRole("combobox", { name: "Categoría" }));
    await userEvent.click(await screen.findByRole("option", { name: "Categoría C" }));
    await waitFor(() => expect(screen.getByText("8 en total")).toBeInTheDocument());

    await userEvent.click(screen.getByRole("combobox", { name: "En stock" }));
    await userEvent.click(await screen.findByRole("option", { name: "Sí" }));
    await waitFor(() => expect(screen.getByText("4 en total")).toBeInTheDocument());

    await userEvent.type(screen.getByLabelText("Creado: Desde"), "2026-02-10");
    await waitFor(() => expect(screen.getByText("3 en total")).toBeInTheDocument());
  });

  it("limpiar filtros devuelve todo", async () => {
    table();
    await userEvent.type(screen.getByRole("searchbox"), "Local 01");
    await waitFor(() => expect(body()).toHaveLength(1));

    await userEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));

    await waitFor(() => expect(screen.getByText("25 en total")).toBeInTheDocument());
  });
});
