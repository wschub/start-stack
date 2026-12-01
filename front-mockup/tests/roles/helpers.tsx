import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type Account } from "../msw/backend";
import { renderApp } from "../test-utils";

/** Abre /roles con la sesión de esa cuenta y espera a que cargue la primera fila. */
export async function openRoles(account: Account, url = "/roles") {
  const view = renderApp(url, { signedInAs: account });
  await screen.findByRole("row", { name: /Ventas/ }, { timeout: 4000 });
  return view;
}

export const roleRow = (name: string) =>
  screen.getByRole("row", { name: new RegExp(`^${name}`), hidden: true });
export const tryRoleRow = (name: string) =>
  screen.queryByRole("row", { name: new RegExp(`^${name}`), hidden: true });

export async function openRowMenu(name: string) {
  await userEvent.click(within(roleRow(name)).getByRole("button", { name: "Acciones de la fila" }));
}

export async function pickRoleAction(name: string, action: string) {
  await openRowMenu(name);
  await userEvent.click(await screen.findByRole("menuitem", { name: action }, { timeout: 4000 }));
}
