import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { APP_NAME } from "@/config";
import { i18n } from "@/i18n";
import { ADMIN } from "./msw/backend";
import { renderApp } from "./test-utils";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

describe("estructura de la aplicación", () => {
  it("muestra el nombre del proyecto en el menú lateral y el panel", async () => {
    renderApp("/", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Panel" })).toBeInTheDocument();
    expect(screen.getByText(APP_NAME)).toBeInTheDocument();
    const nav = screen.getByRole("link", { name: "Usuarios" });
    expect(nav).toHaveAttribute("href", "/users");
  });

  it("navega a Usuarios y a Roles dentro del mismo marco", async () => {
    renderApp("/", { signedInAs: ADMIN });

    await userEvent.click(await screen.findByRole("link", { name: "Roles" }));
    expect(await screen.findByRole("heading", { name: "Roles" })).toBeInTheDocument();
    expect(screen.getByText(APP_NAME)).toBeInTheDocument();
  });

  it("una ruta que no existe muestra el 404, con el marco y un enlace al panel", async () => {
    renderApp("/no-existe", { signedInAs: ADMIN });

    expect(
      await screen.findByRole("heading", { name: "Página no encontrada" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver al panel" })).toHaveAttribute("href", "/");
  });

  it("/403 muestra la página de acceso denegado", async () => {
    renderApp("/403", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Acceso denegado" })).toBeInTheDocument();
  });
});

describe("tema", () => {
  it("el selector cambia a oscuro y lo recuerda", async () => {
    renderApp("/", { signedInAs: ADMIN });

    await userEvent.click(await screen.findByRole("button", { name: "Cambiar tema" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Oscuro" }));

    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(localStorage.getItem("theme")).toBe("dark");
  });
});

describe("idioma", () => {
  it("el selector cambia la interfaz a inglés", async () => {
    renderApp("/", { signedInAs: ADMIN });

    await userEvent.click(await screen.findByRole("button", { name: "Idioma" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "English" }));

    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Users" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });
});
