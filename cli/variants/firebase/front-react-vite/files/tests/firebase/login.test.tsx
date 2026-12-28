import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createFirebaseAuthProvider } from "@/features/auth/adapters/firebase-auth-provider";
import { i18n } from "@/i18n";
import { renderApp } from "../test-utils";
import { fakeSdk } from "./fake-sdk";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

async function signIn(signInError: string) {
  const { sdk } = fakeSdk({ signInError });
  renderApp("/login", { createAuth: (options) => createFirebaseAuthProvider(sdk, options) });
  await userEvent.type(await screen.findByLabelText("Correo electrónico"), "ana@example.com");
  await userEvent.type(screen.getByLabelText("Contraseña"), "una-clave-bastante-larga");
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
  return screen.findByRole("alert");
}

describe("errores de Firebase en el login", () => {
  it.each([
    ["auth/user-disabled", "Esta cuenta está inactiva."],
    ["auth/invalid-credential", "Correo o contraseña incorrectos."],
    ["auth/too-many-requests", "Demasiados intentos"],
    ["auth/network-request-failed", "No se pudo conectar"],
  ])("%s", async (code, message) => {
    expect(await signIn(code)).toHaveTextContent(message);
  });
});
