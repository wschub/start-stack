import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, MANAGER, SUPPORT, usersState } from "./msw/backend";
import { renderApp } from "./test-utils";
import { openUsers, pickRowAction } from "./users/helpers";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const meRequests = () => backend.state.requests.filter((r) => r.path === "/auth/me").length;

async function fillChange(current: string, next: string, confirm = next) {
  await userEvent.type(await screen.findByLabelText("Contraseña actual"), current);
  await userEvent.type(screen.getByLabelText("Contraseña nueva"), next);
  await userEvent.type(screen.getByLabelText("Confirma la contraseña nueva"), confirm);
  await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
}

describe("cambio obligatorio de contraseña", () => {
  it("el login con la marca lleva a la pantalla forzada, sin menú lateral", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { router } = renderApp("/login");
    await userEvent.type(await screen.findByLabelText("Correo electrónico"), SUPPORT.email);
    await userEvent.type(screen.getByLabelText("Contraseña"), SUPPORT.password);
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByText("Debes cambiar tu contraseña")).toBeVisible();
    expect(router.state.location.pathname).toBe("/change-password");
    expect(screen.queryByRole("link", { name: "Panel" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  });

  it("navegar a cualquier otra ruta protegida sigue forzando la pantalla", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { router } = renderApp("/users", { signedInAs: SUPPORT });

    expect(await screen.findByText("Debes cambiar tu contraseña")).toBeVisible();
    expect(router.state.location.pathname).toBe("/change-password");
    for (const path of ["/", "/profile", "/roles", "/lo-que-sea"]) {
      await router.navigate(path);
      await waitFor(() => expect(router.state.location.pathname).toBe("/change-password"));
    }
  });

  it("éxito: token nuevo, la marca pasa a false en el store y entra al panel", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { router, services } = renderApp("/", { signedInAs: SUPPORT });
    await screen.findByText("Debes cambiar tu contraseña");
    const before = services.auth.getAccessToken();

    await fillChange(SUPPORT.password, "una-clave-nueva-larga-9");

    expect(await screen.findByRole("heading", { name: "Panel" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(services.session.getState().user?.mustChangePassword).toBe(false);
    expect(services.auth.getAccessToken()).not.toBe(before);
    // La API ya deja usar el resto: /users responde.
    await router.navigate("/users");
    expect(await screen.findAllByRole("cell", { name: /@example\.com/ })).not.toHaveLength(0);
  });

  it("los errores de contraseña salen en su campo", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { router } = renderApp("/", { signedInAs: SUPPORT });

    await fillChange("no-es-la-inicial", "una-clave-nueva-larga-9");
    expect(await screen.findByText("La contraseña actual no es correcta.")).toBeVisible();
    expect(router.state.location.pathname).toBe("/change-password");
  });

  it("SAME_PASSWORD sale en el campo de la nueva y la sesión sigue forzada", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { services } = renderApp("/", { signedInAs: SUPPORT });

    await fillChange(SUPPORT.password, SUPPORT.password);

    expect(
      await screen.findByText("La contraseña nueva debe ser distinta de la actual."),
    ).toBeVisible();
    expect(services.session.getState().user?.mustChangePassword).toBe(true);
  });

  it("cerrar sesión desde la pantalla lleva al login", async () => {
    backend.requirePasswordChange(SUPPORT);
    const { router, services } = renderApp("/", { signedInAs: SUPPORT });

    await userEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(services.session.getState().status).toBe("anonymous");
  });

  it("sin el campo (Firebase) no hay guard, y /change-password lleva al panel", async () => {
    const { router } = renderApp("/change-password", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Panel" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    await router.navigate("/users");
    expect(await screen.findByRole("heading", { name: "Usuarios" })).toBeVisible();
  });

  it("un 403 PASSWORD_CHANGE_REQUIRED activa el guard, sin bucle y sin ir a /403", async () => {
    const { router } = await openUsers(MANAGER);
    const visited: string[] = [];
    router.subscribe((state) => visited.push(state.location.pathname));
    const before = meRequests();
    // El administrador pone la marca con la sesión de esta persona abierta.
    backend.requirePasswordChange(MANAGER);

    await pickRowAction("user4@example.com", "Desactivar");

    expect(await screen.findByText("Debes cambiar tu contraseña")).toBeVisible();
    expect(router.state.location.pathname).toBe("/change-password");
    expect(visited).not.toContain("/403");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(meRequests() - before).toBe(1); // una sola relectura de /auth/me: no hay bucle
  });
});

describe("administración de usuarios con cambio obligatorio", () => {
  it("el Sheet de alta avisa de que el usuario deberá cambiar su contraseña (jwt)", async () => {
    await openUsers(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    const dialog = await screen.findByRole("dialog");

    expect(
      await within(dialog).findByText("El usuario deberá cambiar su contraseña al iniciar sesión."),
    ).toBeVisible();
  });

  it("con Firebase el aviso no aparece", async () => {
    backend.state.config = { ...backend.state.config, authProvider: "firebase" };
    await openUsers(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    const dialog = await screen.findByRole("dialog");

    await within(dialog).findByLabelText("Correo electrónico");
    expect(within(dialog).queryByText(/deberá cambiar su contraseña/)).not.toBeInTheDocument();
  });

  it("la columna «Cambio de clave pendiente» está oculta por defecto y se activa en el menú de columnas", async () => {
    usersState.items[3]!.mustChangePassword = true;
    usersState.items[4]!.mustChangePassword = false;
    await openUsers(ADMIN);
    expect(screen.queryByRole("columnheader", { name: "Cambio de clave pendiente" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Columnas" }));
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "Cambio de clave pendiente" }),
    );

    // El menú de columnas sigue abierto y Radix oculta la tabla a los lectores de pantalla.
    expect(
      await screen.findByRole("columnheader", { name: "Cambio de clave pendiente", hidden: true }),
    ).toBeInTheDocument();
    const flagged = screen.getByRole("row", { name: /user4@example\.com/, hidden: true });
    expect(within(flagged).getByText("Cambio de clave pendiente")).toBeVisible();
    expect(
      within(screen.getByRole("row", { name: /user5@example\.com/, hidden: true })).queryByText(
        "Cambio de clave pendiente",
      ),
    ).not.toBeInTheDocument();
  });

  it("si el listado no trae el campo, la columna ni se ofrece", async () => {
    await openUsers(ADMIN); // los usuarios semilla no tienen `mustChangePassword`

    await userEvent.click(screen.getByRole("button", { name: "Columnas" }));
    await screen.findByRole("menuitemcheckbox", { name: "Correo" });

    expect(
      screen.queryByRole("menuitemcheckbox", { name: "Cambio de clave pendiente" }),
    ).not.toBeInTheDocument();
  });
});
