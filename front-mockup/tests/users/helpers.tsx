import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { backend, type Account } from "../msw/backend";
import { renderApp } from "../test-utils";

/** Abre /users con la sesión de esa cuenta y espera a que cargue la primera fila. */
export async function openUsers(account: Account, url = "/users") {
  const view = renderApp(url, { signedInAs: account });
  // El menú de usuario también muestra un correo: se espera a una celda de la tabla.
  await screen.findAllByRole("cell", { name: /@example\.com/ }, { timeout: 4000 });
  return view;
}

/** Las peticiones de lista a /users (decodificadas), sin las de otros recursos. */
export const userListRequests = () =>
  backend.state.requests
    .filter((r) => r.method === "GET" && r.path === "/users")
    .map((r) => decodeURIComponent(r.search));

/** `hidden: true`: con el Sheet abierto, Radix oculta la tabla a los lectores de pantalla (aria-hidden). */
export const rowOf = (email: string) =>
  screen.getByRole("row", { name: new RegExp(email.replace(".", "\\.")), hidden: true });
export const tryRowOf = (email: string) =>
  screen.queryByRole("row", { name: new RegExp(email.replace(".", "\\.")), hidden: true });

export async function pickRowAction(email: string, action: string) {
  await userEvent.click(within(rowOf(email)).getByRole("button", { name: "Acciones de la fila" }));
  // El menú de Radix puede tardar en abrirse si la máquina va cargada.
  await userEvent.click(await screen.findByRole("menuitem", { name: action }, { timeout: 4000 }));
}

export const statusOf = (email: string) => {
  const row = rowOf(email);
  return within(row).queryByText("Activo")
    ? "Activo"
    : within(row).queryByText("Inactivo")
      ? "Inactivo"
      : "?";
};

export async function waitForStatus(email: string, status: "Activo" | "Inactivo") {
  await waitFor(() => expect(statusOf(email)).toBe(status));
}
