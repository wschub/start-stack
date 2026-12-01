import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, MANAGER, rolesState } from "../msw/backend";
import { renderApp } from "../test-utils";
import { openUsers, pickRowAction, rowOf } from "../users/helpers";
import { openRoles, pickRoleAction } from "./helpers";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});
afterEach(() => vi.useRealTimers());

const meRequests = () => backend.state.requests.filter((r) => r.path === "/auth/me").length;

/** Simula que la ventana recupera el foco: TanStack Query escucha `visibilitychange`. */
function focusWindow() {
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
}

describe("permisos frescos", () => {
  it("al recuperar el foco relee /auth/me: el menú y la ruta actual reaccionan al permiso perdido", async () => {
    const { router } = await openRoles(MANAGER);
    expect(screen.getByRole("link", { name: "Roles" })).toBeVisible();

    // En otro sitio le quitan el permiso (el backend lo aplica al instante)…
    MANAGER.me = { ...MANAGER.me, permissions: ["users:read"] };
    // …y pasan más de 5 s desde la última lectura.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10_000);
    focusWindow();

    await waitFor(() => expect(router.state.location.pathname).toBe("/403"));
    expect(screen.queryByRole("link", { name: "Roles" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Usuarios" })).toBeVisible();
  });

  it("si el foco vuelve enseguida (menos de 5 s) no repite la petición", async () => {
    await openRoles(MANAGER);
    const before = meRequests();

    focusWindow();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(meRequests()).toBe(before);
  });

  it("ante un 403 relee /auth/me: la acción que ya no corresponde desaparece de la tabla", async () => {
    await openUsers(MANAGER);
    const before = meRequests();
    // El servidor ya no deja actualizar usuarios, pero la sesión aún lo cree.
    MANAGER.me = { ...MANAGER.me, permissions: ["users:read"] };

    await pickRowAction("user4@example.com", "Desactivar");

    await waitFor(() => expect(meRequests()).toBe(before + 1));
    await waitFor(() =>
      expect(
        within(rowOf("user4@example.com")).queryByRole("button", { name: "Acciones de la fila" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("al editarse a sí mismo (quitarse el rol) refresca los permisos y la página actual lleva a /403", async () => {
    const { router } = await openUsers(MANAGER);
    await pickRowAction("user2@example.com", "Editar");
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: "Soporte" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/403"));
    expect(screen.queryByRole("link", { name: "Usuarios" })).not.toBeInTheDocument();
  });

  it("al editar un rol que posees (quitarte permisos) también se refrescan", async () => {
    const { router } = await openRoles(MANAGER);
    await pickRoleAction("Soporte", "Editar");
    const dialog = await screen.findByRole("dialog");
    // «Seleccionar todo» sobre un grupo a medias (usuarios: 2 de 3) lo completa y otro clic lo vacía;
    // sobre uno completo (roles: 3 de 3) lo vacía de una vez.
    const users = await within(dialog).findByRole("checkbox", {
      name: "Seleccionar todo en Usuarios",
    });
    await userEvent.click(users);
    await userEvent.click(users);
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: "Seleccionar todo en Roles y permisos" }),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/403"));
    expect(rolesState.items.find((r) => r.name === "Soporte")?.permissions).toEqual([]);
  });

  it("editar un rol que no tienes no relee /auth/me", async () => {
    await openRoles(MANAGER);
    const before = meRequests();
    await pickRoleAction("Ventas", "Editar");
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: /Editar usuarios/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(meRequests()).toBe(before);
  });
});

describe("Accept-Language", () => {
  it("el cliente envía el idioma actual en cada petición", async () => {
    renderApp("/", { signedInAs: ADMIN });
    await screen.findByRole("heading", { name: "Panel" });
    expect(new Set(backend.state.languages)).toEqual(new Set(["es"]));

    await i18n.changeLanguage("en");
    await userEvent.click(screen.getByRole("link", { name: "Users" }));
    await screen.findAllByRole("cell", { name: /@example\.com/ });

    expect(backend.state.languages.at(-1)).toBe("en");
  });
});
