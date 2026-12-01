import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, NOBODY, SUPPORT } from "../msw/backend";
import { openUsers, rowOf, userListRequests } from "./helpers";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const bodyRows = () => screen.getAllByRole("row").slice(1);

describe("tabla de usuarios", () => {
  it("lista los usuarios con correo, nombre, roles, estado y fecha de alta", async () => {
    await openUsers(ADMIN);

    expect(bodyRows()).toHaveLength(7);
    const row = rowOf("user2@example.com");
    expect(within(row).getByText("Nombre2 Apellido2")).toBeInTheDocument();
    expect(within(row).getByText("Soporte")).toBeInTheDocument();
    expect(within(row).getByText("Activo")).toBeInTheDocument();
    expect(within(rowOf("user6@example.com")).getByText("Inactivo")).toBeInTheDocument();
    expect(screen.getByText("7 en total")).toBeInTheDocument();
  });

  it("solo ofrece ordenar por lo que la API admite (correo, nombre, estado, creado), no por roles", async () => {
    await openUsers(ADMIN);

    for (const name of ["Correo", "Nombre", "Estado", "Creado"]) {
      expect(
        screen.getByRole("button", { name: new RegExp(`Ordenar por ${name}`) }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /Ordenar por Roles/ })).not.toBeInTheDocument();
  });

  it("ordenar por nombre pide sort=firstName y lo escribe en la URL", async () => {
    const { router } = await openUsers(ADMIN);

    await userEvent.click(screen.getByRole("button", { name: /Ordenar por Nombre/ }));
    await userEvent.click(screen.getByRole("button", { name: /Ordenar por Nombre/ }));

    await waitFor(() =>
      expect(decodeURIComponent(router.state.location.search)).toBe("?sort=firstName:desc"),
    );
    await waitFor(() => expect(bodyRows()[0]?.textContent).toContain("user7@example.com"));
  });

  it("la búsqueda global q filtra por correo o nombre", async () => {
    await openUsers(ADMIN);

    await userEvent.type(screen.getByRole("searchbox"), "Nombre3");

    await waitFor(() => expect(bodyRows()).toHaveLength(1));
    expect(userListRequests().at(-1)).toContain("q=Nombre3");
  });

  it("filtra por estado con filter[status]", async () => {
    const { router } = await openUsers(ADMIN);

    await userEvent.click(screen.getByRole("combobox", { name: "Estado" }));
    await userEvent.click(await screen.findByRole("option", { name: "Inactivo" }));

    await waitFor(() => expect(bodyRows()).toHaveLength(2));
    expect(decodeURIComponent(router.state.location.search)).toBe("?filter[status]=INACTIVE");
  });

  it("filtra por rol: las opciones salen de GET /roles con pageSize=100", async () => {
    await openUsers(ADMIN);

    await userEvent.click(screen.getByRole("combobox", { name: "Rol" }));
    expect(await screen.findByRole("option", { name: "Ventas" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: "Soporte" }));

    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    expect(userListRequests().at(-1)).toContain("filter[role]=Soporte");
    const rolesRequest = backend.state.requests.find((r) => r.path === "/roles");
    expect(decodeURIComponent(rolesRequest?.search ?? "")).toContain("pageSize=100");
  });

  it("filtra por fecha de alta con filter[createdAt][from] y [to]", async () => {
    await openUsers(ADMIN);

    await userEvent.type(screen.getByLabelText("Creado: Desde"), "2026-01-12");
    await userEvent.type(screen.getByLabelText("Creado: Hasta"), "2026-01-13");

    await waitFor(() =>
      expect(userListRequests().at(-1)).toContain("filter[createdAt][to]=2026-01-13"),
    );
    expect(userListRequests().at(-1)).toContain("filter[createdAt][from]=2026-01-12");
  });

  it("el estado de la URL sobrevive a recargar: filtro, orden y búsqueda se leen al abrir", async () => {
    await openUsers(ADMIN, "/users?sort=email:desc&filter[status]=ACTIVE&q=example");

    expect(userListRequests()[0]).toBe(
      "?page=1&pageSize=20&sort=email:desc&q=example&filter[status]=ACTIVE",
    );
    expect(bodyRows()).toHaveLength(5);
    expect(screen.getByRole("searchbox")).toHaveValue("example");
  });
});

describe("permisos con can()", () => {
  it("un administrador ve las acciones, la selección y «Nuevo usuario»", async () => {
    await openUsers(ADMIN);

    expect(screen.getByRole("button", { name: "Nuevo usuario" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Acciones de la fila" })).toHaveLength(7);
    expect(screen.getAllByRole("checkbox", { name: "Seleccionar fila" })).toHaveLength(7);
  });

  it("con solo users:read se ve la tabla pero no hay acciones, selección, alta ni filtro de rol", async () => {
    await openUsers(SUPPORT);

    expect(bodyRows()).toHaveLength(7);
    expect(screen.queryByRole("button", { name: "Nuevo usuario" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Acciones de la fila" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Seleccionar fila" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Rol" })).not.toBeInTheDocument();
    // Sin roles:read ni siquiera se pide GET /roles (daría 403).
    expect(backend.state.requests.some((r) => r.path === "/roles")).toBe(false);
  });

  it("sin users:read la ruta lleva al 403", async () => {
    const { router } = (await import("../test-utils")).renderApp("/users", { signedInAs: NOBODY });

    expect(await screen.findByRole("heading", { name: "Acceso denegado" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/403");
  });
});
