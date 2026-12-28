import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createJwtAuthProvider } from "@/features/auth/adapters/jwt-auth-provider";
import type { AuthProvider } from "@/features/auth/auth-provider";
import { i18n } from "@/i18n";
import { ApiError } from "@/lib/api/errors";
import { renderApp } from "./test-utils";

/** Un proveedor que exige verificar el correo antes de completar el registro (con JWT no pasa). */
const unverified = () => Promise.reject(new ApiError(403, "EMAIL_NOT_VERIFIED", ""));

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

async function signUp(changes: Partial<AuthProvider>) {
  const view = renderApp("/register", {
    createAuth: (options) => ({ ...createJwtAuthProvider(options), ...changes }),
  });
  await userEvent.type(await screen.findByLabelText("Nombre"), "Ana");
  await userEvent.type(screen.getByLabelText("Apellido"), "Gómez");
  await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
  await userEvent.type(screen.getByLabelText("Contraseña"), "una-clave-bastante-larga");
  await userEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));
  return view;
}

describe("registro con el correo sin verificar", () => {
  it("envía el correo y, al confirmarlo, completa el registro con los mismos datos", async () => {
    const register = vi.fn(unverified);
    const requestEmailVerification = vi.fn(() => Promise.resolve());
    const { router } = await signUp({ register, requestEmailVerification });

    expect(await screen.findByText(/ana@example.com/)).toBeVisible();
    expect(requestEmailVerification).toHaveBeenCalledTimes(1);

    register.mockImplementation((() => Promise.resolve()) as unknown as typeof unverified);
    await userEvent.click(screen.getByRole("button", { name: "Ya lo verifiqué" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.calls[1]).toEqual(register.mock.calls[0]);
    expect(requestEmailVerification).toHaveBeenCalledTimes(1);
  });

  it("si aún no está verificado lo dice, sin mandar otro correo", async () => {
    const requestEmailVerification = vi.fn(() => Promise.resolve());
    await signUp({ register: unverified, requestEmailVerification });

    await userEvent.click(await screen.findByRole("button", { name: "Ya lo verifiqué" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("aún no está verificado");
    expect(requestEmailVerification).toHaveBeenCalledTimes(1);
  });

  it("se puede reenviar el correo", async () => {
    const requestEmailVerification = vi.fn(() => Promise.resolve());
    await signUp({ register: unverified, requestEmailVerification });

    await userEvent.click(await screen.findByRole("button", { name: "Reenviar correo" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Correo enviado");
    expect(requestEmailVerification).toHaveBeenCalledTimes(2);
  });

  it("si el correo no se pudo enviar, lo dice en vez de darlo por enviado", async () => {
    await signUp({
      register: unverified,
      requestEmailVerification: () => Promise.reject(new ApiError(429, "TOO_MANY_REQUESTS", "")),
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiados intentos");
  });

  it("al volver al login, el proveedor olvida la sesión a medias", async () => {
    const endSession = vi.fn();
    const { router } = await signUp({
      register: unverified,
      requestEmailVerification: () => Promise.resolve(),
      endSession,
    });

    await userEvent.click(await screen.findByRole("link", { name: "Volver a iniciar sesión" }));

    expect(router.state.location.pathname).toBe("/login");
    expect(endSession).toHaveBeenCalled();
  });
});
