import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { productsState } from "../msw/products";
import { renderAt } from "./harness";
import { ProductsPage } from "./products";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const bodyRows = () => screen.getAllByRole("row").slice(1);
const decoded = () => productsState.requests.map((r) => decodeURIComponent(r.replace(/\+/g, " ")));
/** La primera petición de lista (la de la página que se ve; después llegan las precargas). */
const firstRequest = () => decoded()[0];

async function loaded(url = "/") {
  const view = renderAt(<ProductsPage />, url);
  await screen.findByText("Producto 01", {}, { timeout: 3000 }).catch(() => undefined);
  return view;
}

describe("DataTable: carga y paginación", () => {
  it("pide la primera página (20 filas), muestra el total y las páginas", async () => {
    await loaded();

    expect(bodyRows()).toHaveLength(20);
    expect(screen.getByText("45 en total")).toBeInTheDocument();
    expect(screen.getByText("Página 1 de 3")).toBeInTheDocument();
    expect(firstRequest()).toBe("?page=1&pageSize=20");
  });

  it("precarga la página siguiente sin que el usuario la pida", async () => {
    await loaded();

    await waitFor(() =>
      expect(productsState.requests.map((r) => decodeURIComponent(r))).toContain(
        "?page=2&pageSize=20",
      ),
    );
  });

  it("pasar de página escribe page en la URL y trae las filas nuevas", async () => {
    const { search } = await loaded();

    await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }));

    await screen.findByText("Producto 21");
    expect(search()).toBe("?page=2");
    expect(screen.getByText("Página 2 de 3")).toBeInTheDocument();
  });

  it("el selector de tamaño (10/20/50/100) cambia pageSize y vuelve a la página 1", async () => {
    const { search } = await loaded("/?page=2");

    await userEvent.click(screen.getByRole("combobox", { name: "Filas por página" }));
    expect(await screen.findAllByRole("option")).toHaveLength(4);
    await userEvent.click(screen.getByRole("option", { name: "50" }));

    await waitFor(() => expect(bodyRows()).toHaveLength(45));
    expect(search()).toBe("?pageSize=50");
    expect(screen.getByText("Página 1 de 1")).toBeInTheDocument();
  });

  it("si la página queda fuera de rango (la API da 200 con data vacío) se ajusta a la última", async () => {
    const { search } = renderAt(<ProductsPage />, "/?page=9");

    await screen.findByText("Producto 41");
    expect(search()).toBe("?page=3");
    expect(bodyRows()).toHaveLength(5);
  });

  it("el estado de la URL sobrevive a una recarga: se vuelve a leer al montar", async () => {
    const url = "/?page=2&pageSize=10&sort=price:desc&q=Producto&filter[category]=A";
    const { search } = renderAt(<ProductsPage />, url);

    await screen.findByText("Página 2 de 2");
    expect(firstRequest()).toBe(
      "?page=2&pageSize=10&sort=price:desc&q=Producto&filter[category]=A",
    );
    expect(search()).toBe("?page=2&pageSize=10&sort=price:desc&q=Producto&filter[category]=A");
    expect(screen.getByRole("searchbox")).toHaveValue("Producto");
  });

  it("una URL manipulada (campo fuera de la lista blanca) no llega a la API", async () => {
    renderAt(<ProductsPage />, "/?sort=secret:asc&filter[secret]=1&pageSize=7");

    await screen.findByText("Producto 01");
    expect(firstRequest()).toBe("?page=1&pageSize=20");
  });
});

describe("DataTable: orden", () => {
  it("la cabecera cicla asc → desc → sin orden y lo escribe en la URL", async () => {
    const { search } = await loaded();
    const header = () => screen.getByRole("button", { name: /Ordenar por Precio/ });

    await userEvent.click(header());
    await waitFor(() => expect(search()).toBe("?sort=price:asc"));
    await userEvent.click(header());
    await waitFor(() => expect(search()).toBe("?sort=price:desc"));
    await screen.findByText("Producto 45");
    expect(screen.getByRole("columnheader", { name: /Precio/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    await userEvent.click(header());
    await waitFor(() => expect(search()).toBe(""));
  });

  it("admite varios criterios y como máximo 3 (el más antiguo se descarta)", async () => {
    const { search } = await loaded();

    for (const column of ["Nombre", "Categoría", "Precio", "Creado"]) {
      await userEvent.click(
        screen.getByRole("button", { name: new RegExp(`Ordenar por ${column}`) }),
      );
    }

    await waitFor(() => expect(search()).toBe("?sort=category:asc,price:asc,createdAt:asc"));
  });

  it("las columnas que la API no ordena no tienen botón de orden", async () => {
    await loaded();

    expect(screen.queryByRole("button", { name: /Ordenar por En stock/ })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "En stock" })).toBeInTheDocument();
  });
});

describe("DataTable: filtros", () => {
  it("la búsqueda es UNA sola (q), no un cuadro por columna, y se aplica tras una pausa", async () => {
    const { search } = await loaded();
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);

    await userEvent.type(screen.getByRole("searchbox"), "Producto 4");

    await waitFor(() => expect(search()).toBe("?q=Producto 4"));
    await waitFor(() => expect(bodyRows()).toHaveLength(6));
    expect(decoded()).toContain("?page=1&pageSize=20&q=Producto 4");
  });

  it("filtro select: filter[category] en la URL y en la petición", async () => {
    const { search } = await loaded();

    await userEvent.click(screen.getByRole("combobox", { name: "Categoría" }));
    await userEvent.click(await screen.findByRole("option", { name: "Categoría B" }));

    await waitFor(() => expect(search()).toBe("?filter[category]=B"));
    // El desplegable sigue la misma forma «Etiqueta: valor» con y sin selección.
    expect(screen.getByRole("combobox", { name: "Categoría" })).toHaveTextContent(
      "Categoría: Categoría B",
    );
    await waitFor(() => expect(bodyRows()).toHaveLength(15));
    expect(screen.getByText("15 en total")).toBeInTheDocument();
  });

  it("filtro boolean: filter[inStock]=true", async () => {
    const { search } = await loaded();

    await userEvent.click(screen.getByRole("combobox", { name: "En stock" }));
    await userEvent.click(await screen.findByRole("option", { name: "Sí" }));

    await waitFor(() => expect(search()).toBe("?filter[inStock]=true"));
    await waitFor(() => expect(screen.getByText("22 en total")).toBeInTheDocument());
  });

  it("filtro date-range: filter[createdAt][from] y [to]", async () => {
    const { search } = await loaded();

    await userEvent.type(screen.getByLabelText("Creado: Desde"), "2026-01-10");
    await userEvent.type(screen.getByLabelText("Creado: Hasta"), "2026-01-12");

    await waitFor(() =>
      expect(search()).toBe("?filter[createdAt][from]=2026-01-10&filter[createdAt][to]=2026-01-12"),
    );
    await waitFor(() => expect(screen.getByText("6 en total")).toBeInTheDocument());
  });

  it("«Limpiar filtros» va con los filtros: no empuja las acciones (Nuevo / Columnas) a otra línea", async () => {
    await loaded("/?q=Producto");

    const clear = await screen.findByRole("button", { name: "Limpiar filtros" });
    const actions = screen.getByRole("button", { name: "Columnas" }).parentElement;
    expect(actions).not.toContainElement(clear);
    expect(actions).toContainElement(screen.getByRole("button", { name: "Nuevo producto" }));
    // El grupo de filtros puede envolver por dentro; el de acciones no se reparte.
    expect(actions).toHaveClass("shrink-0");
    expect(clear.parentElement).toContainElement(screen.getByRole("searchbox"));
  });

  it("cambiar un filtro vuelve a la página 1 y «Limpiar filtros» lo quita todo", async () => {
    const { search } = await loaded("/?page=2");

    await userEvent.click(screen.getByRole("combobox", { name: "Categoría" }));
    await userEvent.click(await screen.findByRole("option", { name: "Categoría A" }));
    await waitFor(() => expect(search()).toBe("?filter[category]=A"));

    await userEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(search()).toBe(""));
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument();
  });
});

describe("DataTable: columnas, filas y errores", () => {
  it("el menú de columnas oculta una columna y lo recuerda", async () => {
    await loaded();

    await userEvent.click(screen.getByRole("button", { name: "Columnas" }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Precio" }));

    await waitFor(() =>
      expect(screen.queryByRole("columnheader", { name: /Precio/ })).not.toBeInTheDocument(),
    );
    expect(JSON.parse(localStorage.getItem("table:products:columns") ?? "{}")).toEqual({
      price: false,
    });
  });

  it("acciones de fila: abre el menú y ejecuta la acción", async () => {
    const onSelect = vi.fn();
    renderAt(
      <ProductsPage rowActions={(row) => [{ label: "Ver", onSelect: () => onSelect(row.id) }]} />,
    );
    await screen.findByText("Producto 01");

    await userEvent.click(screen.getAllByRole("button", { name: "Acciones de la fila" })[0]!);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Ver" }));

    expect(onSelect).toHaveBeenCalledWith("p01");
  });

  it("un menú de fila abierto sobrevive a que la página se vuelva a pintar con callbacks nuevos", async () => {
    // Regresión: las acciones nuevas en cada render recreaban las columnas, se remontaban las celdas y el
    // menú abierto desaparecía (visto en el smoke real, de forma intermitente).
    let rerender: () => void = () => {};
    function Page() {
      const [count, setCount] = useState(0);
      rerender = () => setCount((n) => n + 1);
      return (
        <ProductsPage
          rowActions={(row) => [{ label: `Ver ${row.id} (${count})`, onSelect: () => {} }]}
        />
      );
    }
    renderAt(<Page />);
    await screen.findByText("Producto 01");
    await userEvent.click(screen.getAllByRole("button", { name: "Acciones de la fila" })[0]!);
    expect(await screen.findByRole("menuitem", { name: "Ver p01 (0)" })).toBeInTheDocument();

    act(() => rerender());

    expect(await screen.findByRole("menuitem", { name: "Ver p01 (1)" })).toBeInTheDocument();
  });

  it("una fila sin acciones permitidas no muestra el menú", async () => {
    renderAt(
      <ProductsPage
        rowActions={(row) => (row.id === "p01" ? [] : [{ label: "Ver", onSelect: () => {} }])}
      />,
    );
    await screen.findByText("Producto 01");

    expect(screen.getAllByRole("button", { name: "Acciones de la fila" })).toHaveLength(19);
  });

  it("selección de filas y acciones masivas: reciben las filas y pueden limpiar la selección", async () => {
    const run = vi.fn();
    renderAt(
      <ProductsPage
        bulk={({ rows, clear }) => (
          <button
            onClick={() => {
              run(rows.map((row) => row.id));
              clear();
            }}
          >
            Aplicar
          </button>
        )}
      />,
    );
    await screen.findByText("Producto 01");

    const boxes = screen.getAllByRole("checkbox", { name: "Seleccionar fila" });
    await userEvent.click(boxes[0]!);
    await userEvent.click(boxes[2]!);
    expect(await screen.findByText("2 seleccionadas", { selector: "span" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));

    expect(run).toHaveBeenCalledWith(["p01", "p03"]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Aplicar" })).not.toBeInTheDocument(),
    );
  });

  it("«seleccionar todas» marca las de la página y cambiar de página vacía la selección", async () => {
    renderAt(<ProductsPage bulk={() => null} />);
    await screen.findByText("Producto 01");

    await userEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todas las filas" }));
    expect(await screen.findByText("20 seleccionadas", { selector: "span" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    await screen.findByText("Producto 21");
    await waitFor(() => expect(screen.queryByText(/seleccionadas/)).not.toBeInTheDocument());
  });

  it("un error del servidor se muestra con «Reintentar», que vuelve a pedir", async () => {
    productsState.failNext = 500;
    productsState.failTimes = 3;
    renderAt(<ProductsPage />);

    expect(await screen.findByRole("alert", {}, { timeout: 6000 })).toHaveTextContent(
      "No se pudieron cargar los datos.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    await screen.findByText("Producto 01");
  }, 15000);

  it("sin resultados muestra el aviso", async () => {
    renderAt(<ProductsPage />, "/?q=zzzz");

    expect(await screen.findByText("Sin resultados.")).toBeInTheDocument();
  });
});
