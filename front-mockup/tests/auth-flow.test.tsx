import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, NOBODY, SUPPORT } from "./msw/backend";
import { renderApp } from "./test-utils";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

async function fillAndSubmit(email: string, password: string) {
  await userEvent.type(await screen.findByLabelText("Correo electrónico"), email);
  await userEvent.type(screen.getByLabelText("Contraseña"), password);
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("login", () => {
  it("entra con credenciales buenas y llega al panel con su menú", async () => {
    const { router } = renderApp("/login");

    await fillAndSubmit(ADMIN.email, ADMIN.password);

    expect(await screen.findByRole("heading", { name: "Panel" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
    expect(screen.getByRole("link", { name: "Roles" })).toBeInTheDocument();
  });

  it("con credenciales malas muestra el error y no entra", async () => {
    const { router } = renderApp("/login");

    await fillAndSubmit(ADMIN.email, "mala");

    expect(await screen.findByRole("alert")).toHaveTextContent("Correo o contraseña incorrectos.");
    expect(router.state.location.pathname).toBe("/login");
  });

  it("valida en el formulario antes de llamar a la API", async () => {
    renderApp("/login");

    await userEvent.click(await screen.findByRole("button", { name: "Entrar" }));

    expect(await screen.findAllByText("Este campo es obligatorio.")).toHaveLength(2);
    expect(backend.state.counter).toBe(0);
  });

  it("vuelve a la página a la que iba antes de que le pidieran entrar", async () => {
    const { router } = renderApp("/profile");
    await screen.findByRole("button", { name: "Entrar" });
    expect(router.state.location.pathname).toBe("/login");

    await fillAndSubmit(ADMIN.email, ADMIN.password);

    expect(await screen.findByRole("heading", { name: "Perfil" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profile");
  });
});

describe("sesión", () => {
  it("al abrir con la cookie de una visita anterior, entra solo (refresh silencioso)", async () => {
    renderApp("/", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Panel" })).toBeInTheDocument();
    expect(backend.state.refreshCalls).toBe(1);
  });

  it("sin cookie, el refresh silencioso no abre sesión y manda al login", async () => {
    const { router } = renderApp("/users", { signedInAs: undefined });
    backend.state.cookie = null;

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("cerrar sesión borra la sesión, vuelve al login y la cookie ya no sirve", async () => {
    const { router } = renderApp("/", { signedInAs: ADMIN });
    await userEvent.click(await screen.findByRole("button", { name: "Menú de usuario" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Cerrar sesión" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(backend.state.cookie).toBeNull();
  });

  it("si el servidor rechaza la sesión a mitad de uso, se vuelve al login", async () => {
    const { router, services } = renderApp("/", { signedInAs: ADMIN });
    await screen.findByRole("heading", { name: "Panel" });

    backend.expireAccessTokens();
    backend.state.cookie = null;
    await services.api.request("/auth/me").catch(() => undefined);

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
});

describe("guards por permiso", () => {
  it("sin users:read ni roles:read, /users y /roles llevan al 403", async () => {
    const { router } = renderApp("/users", { signedInAs: NOBODY });

    expect(await screen.findByRole("heading", { name: "Acceso denegado" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/403");
  });

  it("con users:read pero sin roles:read, ve Usuarios, no ve Roles y /roles da 403", async () => {
    const { router } = renderApp("/", { signedInAs: SUPPORT });

    expect(await screen.findByRole("link", { name: "Usuarios" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Roles" })).not.toBeInTheDocument();

    await router.navigate("/roles");
    expect(await screen.findByRole("heading", { name: "Acceso denegado" })).toBeInTheDocument();
  });

  it("un administrador entra en /roles", async () => {
    renderApp("/roles", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Roles" })).toBeInTheDocument();
  });
});

describe("perfil", () => {
  it("muestra los datos, los roles y los permisos de /auth/me", async () => {
    renderApp("/profile", { signedInAs: ADMIN });

    expect(await screen.findByRole("heading", { name: "Perfil" })).toBeInTheDocument();
    expect(screen.getAllByText("Ada Admin").length).toBeGreaterThan(0);
    expect(screen.getAllByText("SUPER_ADMIN").length).toBeGreaterThan(0);
    expect(screen.getByText("users:read")).toBeInTheDocument();
  });
});
