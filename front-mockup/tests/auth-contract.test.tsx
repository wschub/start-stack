import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createServices } from "@/app/services";
import { createJwtAuthProvider } from "@/features/auth/adapters/jwt-auth-provider";
import type { AuthProvider, AuthProviderFactory } from "@/features/auth/auth-provider";
import { login, refreshSession, restoreSession } from "@/features/auth/session-actions";
import { i18n } from "@/i18n";
import { createApiClient } from "@/lib/api/client";
import { ADMIN, API, backend } from "./msw/backend";
import { server } from "./setup";
import { renderApp } from "./test-utils";

/**
 * Los enganches por los que otro proveedor de identidad (p. ej. Firebase) entra en la aplicación sin tocar
 * pantallas: aquí se hace pasar por él el adaptador JWT con algunas piezas cambiadas.
 */
const providerWith =
  (changes: Partial<AuthProvider>): AuthProviderFactory =>
  (options) => ({ ...createJwtAuthProvider(options), ...changes });

const inactive = () =>
  HttpResponse.json({ status: 403, code: "ACCOUNT_INACTIVE" }, { status: 403 });

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

describe("cookies de la API", () => {
  const credentialsWith = async (usesCookies: boolean) => {
    const seen: (RequestCredentials | undefined)[] = [];
    const services = createServices({
      baseUrl: API,
      fetch: (_url, init) => {
        seen.push(init?.credentials);
        return Promise.resolve(HttpResponse.json({}));
      },
      createAuth: providerWith({ usesCookies, getAccessToken: () => Promise.resolve("t") }),
    });
    await services.api.request("/ping");
    return seen;
  };

  it("con un proveedor que usa cookies, las peticiones las llevan", async () => {
    expect(await credentialsWith(true)).toEqual(["include"]);
  });

  // Con `include`, el navegador bloquea la respuesta si la API no admite credenciales por CORS.
  it("sin cookies, las peticiones no piden credenciales", async () => {
    expect(await credentialsWith(false)).toEqual(["omit"]);
  });
});

describe("token asíncrono", () => {
  it("el cliente espera el token antes de pedir", async () => {
    let authorization: string | null = null;
    server.use(
      http.get(`${API}/ping`, ({ request }) => {
        authorization = request.headers.get("Authorization");
        return HttpResponse.json({});
      }),
    );
    const api = createApiClient({
      baseUrl: API,
      tokens: {
        getAccessToken: () => Promise.resolve("token-renovado"),
        refresh: () => Promise.resolve(null),
      },
    });

    await api.request("/ping");

    expect(authorization).toBe("Bearer token-renovado");
  });
});

describe("las operaciones de cuenta pasan por el proveedor", () => {
  it("el registro llama a register() del proveedor", async () => {
    const register = vi.fn(() => Promise.resolve());
    renderApp("/register", { createAuth: providerWith({ register }) });

    await userEvent.type(await screen.findByLabelText("Nombre"), "Ana");
    await userEvent.type(screen.getByLabelText("Apellido"), "Gómez");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.type(screen.getByLabelText("Contraseña"), "una-clave-bastante-larga");
    await userEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));

    await waitFor(() =>
      expect(register).toHaveBeenCalledWith({
        firstName: "Ana",
        lastName: "Gómez",
        email: "ana@example.com",
        password: "una-clave-bastante-larga",
        locale: "es",
      }),
    );
  });

  it("jwt: cambiar la contraseña deja en memoria el token nuevo", async () => {
    const services = createServices({ baseUrl: API });
    await login(services, { email: ADMIN.email, password: ADMIN.password });
    const before = await services.auth.getAccessToken();

    await services.auth.changePassword({
      currentPassword: ADMIN.password,
      newPassword: "otra-clave-bastante-larga",
    });

    const after = await services.auth.getAccessToken();
    expect(after).toEqual(expect.any(String));
    expect(after).not.toBe(before);
    // Y es el bueno: la API lo acepta sin tener que renovar.
    await services.api.request("/auth/me");
    expect(backend.state.refreshCalls).toBe(0);
  });
});

describe("capacidades del proveedor", () => {
  it("jwt: recupera por enlace o código y solo si el backend lo admite", () => {
    expect(createServices({ baseUrl: API }).auth.capabilities).toEqual({
      resetByCode: true,
      resetsPasswordItself: false,
      adminSetsPassword: true,
    });
  });

  it("sin códigos, recuperar contraseña no ofrece método ni «ya tengo un código»", async () => {
    const requestPasswordReset = vi.fn(() => Promise.resolve());
    renderApp("/forgot-password", {
      createAuth: providerWith({
        capabilities: {
          resetByCode: false,
          resetsPasswordItself: false,
          adminSetsPassword: true,
        },
        requestPasswordReset,
      }),
    });

    await userEvent.type(await screen.findByLabelText("Correo electrónico"), "ana@example.com");

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /código/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /enviar/i }));
    await waitFor(() =>
      expect(requestPasswordReset).toHaveBeenCalledWith({
        email: "ana@example.com",
        method: "link",
      }),
    );
  });

  it("si el proveedor recupera por su cuenta, el enlace sale aunque el backend diga que no", async () => {
    backend.state.config = { ...backend.state.config, passwordReset: false };
    renderApp("/login", {
      createAuth: providerWith({
        capabilities: {
          resetByCode: false,
          resetsPasswordItself: true,
          adminSetsPassword: true,
        },
      }),
    });

    expect(await screen.findByRole("link", { name: /olvidaste/i })).toBeVisible();
  });
});

describe("cuando la sesión termina, el proveedor se entera", () => {
  const setUp = () => {
    const endSession = vi.fn();
    const services = createServices({ baseUrl: API, createAuth: providerWith({ endSession }) });
    return { services, endSession };
  };

  it("sesión caducada sin poder renovarla", async () => {
    const { services, endSession } = setUp();

    await expect(services.api.list("/users")).rejects.toMatchObject({ status: 401 });

    expect(endSession).toHaveBeenCalledTimes(1);
    expect(services.session.getState().status).toBe("anonymous");
  });

  it("cuenta desactivada con la aplicación abierta", async () => {
    const { services, endSession } = setUp();
    await login(services, { email: ADMIN.email, password: ADMIN.password });
    backend.deactivate(ADMIN);

    await refreshSession(services);

    expect(endSession).toHaveBeenCalled();
  });

  it.each([
    [
      "al restaurarla",
      (services: ReturnType<typeof setUp>["services"]) => restoreSession(services),
    ],
    [
      "al entrar",
      (services: ReturnType<typeof setUp>["services"]) =>
        login(services, { email: ADMIN.email, password: ADMIN.password }).catch(() => undefined),
    ],
  ])("cuenta desactivada %s", async (_case, open) => {
    const { services, endSession } = setUp();
    backend.signInCookie(ADMIN);
    server.use(http.get(`${API}/auth/me`, inactive));

    await open(services);

    expect(endSession).toHaveBeenCalled();
  });

  it("un fallo de red al restaurar NO la da por terminada", async () => {
    const { services, endSession } = setUp();
    backend.signInCookie(ADMIN);
    server.use(http.get(`${API}/auth/me`, () => HttpResponse.error()));

    await restoreSession(services);

    expect(endSession).not.toHaveBeenCalled();
    expect(services.session.getState().status).toBe("unavailable");
  });

  it("si el proveedor avisa de que se cerró en otro sitio, se vuelve al login", async () => {
    let closedElsewhere: () => void = () => undefined;
    const { router } = renderApp("/", {
      signedInAs: ADMIN,
      createAuth: providerWith({
        onSessionEnded: (listener) => {
          closedElsewhere = listener;
        },
      }),
    });
    await screen.findByRole("heading", { name: "Panel" });

    closedElsewhere();

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
});

describe("cuenta del proveedor sin usuario en la API", () => {
  it("al entrar se explica que falta completar el registro", async () => {
    server.use(
      http.get(`${API}/auth/me`, () =>
        HttpResponse.json({ status: 401, code: "USER_NOT_REGISTERED" }, { status: 401 }),
      ),
    );
    renderApp("/login");

    await userEvent.type(await screen.findByLabelText("Correo electrónico"), ADMIN.email);
    await userEvent.type(screen.getByLabelText("Contraseña"), ADMIN.password);
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("todavía no está registrada");
  });
});
