import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, API, backend, NOBODY } from "./msw/backend";
import { server } from "./setup";
import { renderApp } from "./test-utils";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const type = async (label: string | RegExp, value: string) =>
  userEvent.type(await screen.findByLabelText(label), value);
const click = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole("button", { name }));

const STRONG = "una-clave-muy-larga-1";

describe("GET /auth/config condiciona las rutas y los enlaces", () => {
  it("con todo activo, el login ofrece recuperar la contraseña y crear cuenta", async () => {
    renderApp("/login");

    expect(await screen.findByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Crea una" })).toBeVisible();
  });

  it("sin registro público: no hay enlace y /register redirige al login", async () => {
    backend.state.config = { ...backend.state.config, publicRegistration: false };
    const { router } = renderApp("/register");

    expect(await screen.findByRole("button", { name: "Entrar" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByRole("link", { name: "Crea una" })).not.toBeInTheDocument();
  });

  it("sin recuperación: no hay enlace y /forgot-password y /reset-password redirigen", async () => {
    backend.state.config = { ...backend.state.config, passwordReset: false };
    const first = renderApp("/forgot-password");
    await screen.findByRole("button", { name: "Entrar" });
    expect(first.router.state.location.pathname).toBe("/login");
    expect(screen.queryByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeNull();
    first.unmount();

    const second = renderApp("/reset-password?token=x");
    await screen.findByRole("button", { name: "Entrar" });
    expect(second.router.state.location.pathname).toBe("/login");
  });

  it("si la configuración no se puede leer, la app asume solo login y no se rompe", async () => {
    server.use(http.get(`${API}/auth/config`, () => HttpResponse.error()));
    const { router } = renderApp("/register");

    expect(await screen.findByRole("button", { name: "Entrar" }, { timeout: 4000 })).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByRole("link", { name: "Crea una" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeNull();
  });

  it("sin passwordChange el perfil no tiene la sección de cambio de contraseña", async () => {
    backend.state.config = { ...backend.state.config, passwordChange: false };
    renderApp("/profile", { signedInAs: ADMIN });

    await screen.findByRole("heading", { name: "Perfil" });
    await screen.findByText("Tus datos");
    expect(screen.queryByText("Cambiar contraseña")).not.toBeInTheDocument();
  });
});

describe("registro", () => {
  async function fill(email: string, password: string) {
    await type("Nombre", "Eva");
    await type("Apellido", "Ríos");
    await type("Correo electrónico", email);
    await type(/^Contraseña/, password);
  }

  it("201: pasa al login con aviso y sin abrir sesión", async () => {
    const { router, services } = renderApp("/register");
    await fill("eva@example.com", STRONG);
    await click("Crear cuenta");

    expect(await screen.findByText("Cuenta creada. Inicia sesión para continuar.")).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(services.session.getState().status).toBe("anonymous");
    expect(backend.state.registered).toHaveLength(1);
  });

  it("muestra la política de la contraseña y valida 12–128 antes de llamar", async () => {
    renderApp("/register");
    expect(await screen.findByText(/Entre 12 y 128 caracteres/)).toBeVisible();
    await fill("eva@example.com", "corta");
    await click("Crear cuenta");

    expect(await screen.findByText("Usa entre 12 y 128 caracteres.")).toBeVisible();
    expect(backend.state.registered).toHaveLength(0);
  });

  it("409: el error va al campo del correo, traducido", async () => {
    renderApp("/register");
    await fill(ADMIN.email, STRONG);
    await click("Crear cuenta");

    expect(
      await screen.findByText("Ya existe una cuenta con ese correo electrónico."),
    ).toBeVisible();
    expect(screen.queryByText("EMAIL_ALREADY_EXISTS")).not.toBeInTheDocument();
  });

  it("429: mensaje traducido de límite de peticiones", async () => {
    backend.state.rateLimited = true;
    renderApp("/register");
    await fill("eva@example.com", STRONG);
    await click("Crear cuenta");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Demasiados intentos. Prueba de nuevo en unos minutos.",
    );
  });

  it("la contraseña se puede mostrar y ocultar, con autocomplete correcto", async () => {
    renderApp("/register");
    const password = await screen.findByLabelText(/^Contraseña/);
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Correo electrónico")).toHaveAttribute("autocomplete", "username");

    await userEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
    expect(password).toHaveAttribute("type", "text");
  });
});

describe("recuperar contraseña", () => {
  it("siempre el mismo mensaje, exista o no la cuenta (no enumera)", async () => {
    const known = renderApp("/forgot-password");
    await type("Correo electrónico", ADMIN.email);
    await click("Enviar instrucciones");
    const knownText = (await screen.findByRole("status")).textContent;
    known.unmount();

    renderApp("/forgot-password");
    await type("Correo electrónico", "nadie-conoce@example.com");
    await click("Enviar instrucciones");
    const unknownText = (await screen.findByRole("status")).textContent;

    expect(unknownText).toBe(knownText);
    expect(backend.state.forgotRequests.map((r) => r.method)).toEqual(["link", "link"]);
  });

  it("con «código» aparece el formulario de reset y canjearlo lleva al login con aviso", async () => {
    const { router } = renderApp("/forgot-password");
    await type("Correo electrónico", ADMIN.email);
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Un código de 6 dígitos" }));
    await click("Enviar instrucciones");

    expect(await screen.findByText(/le hemos enviado un código de 6 dígitos/)).toBeVisible();
    const form = screen.getByText("Elige una contraseña nueva").closest("div[data-slot='card']");
    expect(form).not.toBeNull();
    await userEvent.type(screen.getByLabelText("Código de 6 dígitos"), "123456");
    await userEvent.type(screen.getAllByLabelText(/^Contraseña nueva/)[0]!, "otra-clave-larga-99");
    await click("Actualizar contraseña");

    expect(await screen.findByText("Contraseña actualizada. Entra con la nueva.")).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(ADMIN.password).toBe("otra-clave-larga-99");
  });

  it("un código incorrecto da el mensaje traducido de intentos máximos", async () => {
    renderApp("/forgot-password");
    await click("Ya tengo un código");
    await type("Código de 6 dígitos", "000000");
    await userEvent.type(screen.getAllByLabelText(/^Correo electrónico/)[1]!, ADMIN.email);
    await type(/^Contraseña nueva/, "otra-clave-larga-99");
    await click("Actualizar contraseña");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El código no es válido o ha caducado. Tras 5 intentos fallidos hay que pedir uno nuevo.",
    );
  });
});

describe("reset con enlace", () => {
  it("lee el token y lo quita de la URL con history.replaceState", async () => {
    window.history.pushState({}, "", "/reset-password?token=reset-token-1");
    backend.state.resetTokens.set("reset-token-1", ADMIN.email);
    const { router } = renderApp("/reset-password?token=reset-token-1");

    await type(/^Contraseña nueva/, "otra-clave-larga-99");
    expect(window.location.search).toBe("");
    await click("Actualizar contraseña");

    expect(await screen.findByText("Contraseña actualizada. Entra con la nueva.")).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("con una sesión abierta en esa pestaña, el reset la cierra y lleva al login con el aviso", async () => {
    backend.state.resetTokens.set("reset-token-1", ADMIN.email);
    const { router, services } = renderApp("/reset-password?token=reset-token-1", {
      signedInAs: ADMIN,
    });
    await type(/^Contraseña nueva/, "otra-clave-larga-99");
    await click("Actualizar contraseña");

    expect(await screen.findByText("Contraseña actualizada. Entra con la nueva.")).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
    expect(services.session.getState().status).toBe("anonymous");
  });

  it("INVALID_RESET_TOKEN: mensaje traducido y enlace para pedir uno nuevo", async () => {
    renderApp("/reset-password?token=caducado");
    await type(/^Contraseña nueva/, "otra-clave-larga-99");
    await click("Actualizar contraseña");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Este enlace de recuperación no es válido o ha caducado. Pide uno nuevo.",
    );
    expect(screen.getByRole("link", { name: "Pedir un enlace nuevo" })).toBeVisible();
  });

  it("WEAK_PASSWORD de la API sale en el campo (si el cliente no la valida antes)", async () => {
    backend.state.resetTokens.set("reset-token-1", ADMIN.email);
    renderApp("/reset-password?token=reset-token-1");
    await type(/^Contraseña nueva/, "corta");
    await click("Actualizar contraseña");

    expect(await screen.findByText("Usa entre 12 y 128 caracteres.")).toBeVisible();
  });

  it("sin token, dice que el enlace no vale", async () => {
    renderApp("/reset-password");
    expect(
      await screen.findByText("Este enlace de recuperación no es válido. Pide uno nuevo."),
    ).toBeVisible();
  });
});

describe("perfil", () => {
  it("edita nombre, apellido e idioma: actualiza el store y la interfaz cambia de idioma", async () => {
    const { services } = renderApp("/profile", { signedInAs: ADMIN });
    const first = await screen.findByLabelText("Nombre");
    await userEvent.clear(first);
    await userEvent.type(first, "Adela");
    await userEvent.click(screen.getByLabelText("Idioma de la interfaz"));
    await userEvent.click(await screen.findByRole("option", { name: "English" }));
    await click("Guardar cambios");

    await waitFor(() => expect(services.session.getState().user?.firstName).toBe("Adela"));
    expect(services.session.getState().user?.locale).toBe("en");
    await waitFor(() => expect(i18n.resolvedLanguage).toBe("en"));
    expect(await screen.findByText("Save changes")).toBeVisible();
  });

  it("correo, roles y permisos son de solo lectura", async () => {
    renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByText("Tus datos");

    expect(screen.queryByLabelText("Correo")).not.toBeInTheDocument();
    expect(screen.getByText(ADMIN.email, { selector: "dd" })).toBeVisible();
    expect(screen.getByText("SUPER_ADMIN")).toBeVisible();
  });

  it("al iniciar sesión, el idioma del perfil fija el de la interfaz", async () => {
    const withEnglish = { ...ADMIN.me.user, locale: "en" };
    ADMIN.me = { ...ADMIN.me, user: withEnglish };
    renderApp("/login");
    await type("Correo electrónico", ADMIN.email);
    await type("Contraseña", ADMIN.password);
    await click("Entrar");

    await waitFor(() => expect(i18n.resolvedLanguage).toBe("en"));
  });
});

describe("cambio de contraseña", () => {
  async function fill(current: string, next: string, confirm = next) {
    await type("Contraseña actual", current);
    await type("Contraseña nueva", next);
    await type("Confirma la contraseña nueva", confirm);
    await click("Cambiar contraseña");
  }

  it("cambia, sustituye el access token en memoria y la sesión sigue viva", async () => {
    const { services } = renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByText("Tus datos");
    const before = services.auth.getAccessToken();

    await fill(ADMIN.password, "otra-clave-larga-99");

    expect(await screen.findByText("Contraseña cambiada.")).toBeVisible();
    expect(services.auth.getAccessToken()).not.toBe(before);
    expect(services.auth.getAccessToken()).not.toBeNull();
    expect(services.session.getState().status).toBe("authenticated");
    // El token nuevo sirve: la siguiente petición no pide volver a entrar.
    await services.api.request("/auth/me");
  });

  it("INVALID_CURRENT_PASSWORD sale en el campo de la contraseña actual", async () => {
    renderApp("/profile", { signedInAs: ADMIN });
    await fill("no-es-la-actual", "otra-clave-larga-99");

    expect(await screen.findByText("La contraseña actual no es correcta.")).toBeVisible();
  });

  it("SAME_PASSWORD sale en el campo de la nueva", async () => {
    renderApp("/profile", { signedInAs: ADMIN });
    await fill(ADMIN.password, ADMIN.password);

    expect(
      await screen.findByText("La contraseña nueva debe ser distinta de la actual."),
    ).toBeVisible();
  });

  it("la confirmación debe coincidir (sin llamar a la API)", async () => {
    renderApp("/profile", { signedInAs: ADMIN });
    await fill(ADMIN.password, "otra-clave-larga-99", "otra-distinta-1234");

    expect(await screen.findByText("Las contraseñas no coinciden.")).toBeVisible();
    expect(backend.state.requests.some((r) => r.path === "/auth/password/change")).toBe(false);
  });

  it("autocomplete: current-password para la actual y new-password para la nueva", async () => {
    renderApp("/profile", { signedInAs: ADMIN });
    expect(await screen.findByLabelText("Contraseña actual")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    expect(screen.getByLabelText("Contraseña nueva")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
  });

  it("un 401 PASSWORD_CHANGED (la contraseña cambió en otra pestaña) se resuelve con el refresh normal", async () => {
    const { services } = renderApp("/", { signedInAs: ADMIN });
    await screen.findByRole("heading", { name: "Panel" });
    const old = services.auth.getAccessToken();
    // Otra pestaña cambia la contraseña: el token de ésta queda obsoleto, pero la cookie compartida vale.
    const other = renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByText("Tus datos");
    await fill(ADMIN.password, "otra-clave-larga-99");
    await screen.findByText("Contraseña cambiada.");
    other.unmount();
    const refreshes = backend.state.refreshCalls;

    services.auth.adoptAccessToken(old ?? "");
    const me = await services.api.request<{ user: { email: string } }>("/auth/me");

    expect(me.user.email).toBe(ADMIN.email);
    expect(backend.state.refreshCalls).toBe(refreshes + 1);
    expect(services.session.getState().status).toBe("authenticated");
  });
});

describe("panel sin permisos", () => {
  it("una cuenta sin ningún permiso ve el estado vacío claro", async () => {
    renderApp("/", { signedInAs: NOBODY });

    expect(await screen.findByText("Tu cuenta aún no tiene permisos")).toBeVisible();
    expect(
      screen.getByText("Contacta con un administrador para que te asigne un rol."),
    ).toBeVisible();
    expect(screen.queryByText("Usuarios")).not.toBeInTheDocument();
  });
});
