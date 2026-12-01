import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { productsState } from "../msw/products";
import { renderAt } from "./harness";
import { ProductsPage } from "./products";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

async function openCreate(onSaved?: () => void) {
  renderAt(<ProductsPage onSaved={onSaved} />);
  await screen.findByText("Producto 01");
  await userEvent.click(screen.getByRole("button", { name: "Nuevo producto" }));
  return screen.findByRole("dialog");
}

describe("useResourceSheet: un solo Sheet por página", () => {
  it("crear: abre el panel «Nuevo producto», valida con zod y guarda con POST", async () => {
    const onSaved = vi.fn();
    const dialog = await openCreate(onSaved);
    expect(within(dialog).getByText("Nuevo producto", { selector: "h2" })).toBeInTheDocument();

    await userEvent.clear(within(dialog).getByLabelText("Nombre"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));
    expect(await within(dialog).findByText("El nombre es obligatorio")).toBeInTheDocument();
    expect(productsState.items).toHaveLength(45);

    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Mesa nueva");
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(productsState.items.at(-1)?.name).toBe("Mesa nueva");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("editar: el mismo panel, con los datos de la fila, guarda con PATCH", async () => {
    renderAt(<ProductsPage />);
    await screen.findByText("Producto 01");

    await userEvent.click(screen.getAllByRole("button", { name: "Acciones de la fila" })[0]!);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Editar producto", { selector: "h2" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nombre")).toHaveValue("Producto 01");

    await userEvent.clear(within(dialog).getByLabelText("Nombre"));
    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Renombrado");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(productsState.items[0]?.name).toBe("Renombrado");
  });

  it("al reabrir en crear, el formulario vuelve vacío (no arrastra la fila editada)", async () => {
    renderAt(<ProductsPage />);
    await screen.findByText("Producto 01");
    await userEvent.click(screen.getAllByRole("button", { name: "Acciones de la fila" })[0]!);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancelar" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Nuevo producto" }));

    const dialog = await screen.findByRole("dialog");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(dialog).getByLabelText("Nombre")).toHaveValue("");
  });

  it("cancelar cierra sin llamar a la API", async () => {
    const dialog = await openCreate();

    await userEvent.type(within(dialog).getByLabelText("Nombre"), "No se guarda");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(productsState.items).toHaveLength(45);
  });

  it("un error de campo de la API ({field, code}) se muestra en ese campo y el panel sigue abierto", async () => {
    const dialog = await openCreate();
    productsState.rejectWrite = [{ field: "name", code: "INVALID_NAME" }];

    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Repetido");
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    expect(
      await within(dialog).findByText("El nombre o el apellido no son válidos."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("un error que no encaja en ningún campo sale como aviso general", async () => {
    const dialog = await openCreate();
    productsState.rejectWrite = [{ field: "desconocido", code: "x" }];

    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Algo");
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Algunos datos no son válidos.",
    );
  });
});
