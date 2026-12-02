import { screen, within } from "@testing-library/react";
import { type Account } from "../msw/backend";
import { renderApp } from "../test-utils";

/** Abre /settings con la sesión de esa cuenta y espera a que cargue la primera fila. */
export async function openSettings(account: Account, url = "/settings") {
  const view = renderApp(url, { signedInAs: account });
  await screen.findByText("Registro público", undefined, { timeout: 4000 });
  return view;
}

/** La fila de un ajuste por su nombre visible. */
export const settingRow = (label: string | RegExp) =>
  screen.getByRole("row", { name: label, hidden: true });

export const inRow = (label: string | RegExp) => within(settingRow(label));
