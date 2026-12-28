import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, API, backend } from "./msw/backend";
import { server } from "./setup";
import { renderApp } from "./test-utils";

/** Solo un rechazo de la API (401, 403) cierra la sesión. Que falle o no conteste no dice nada de ella. */
beforeEach(async () => {
  await i18n.changeLanguage("es");
});

const fail = (method: "get" | "post", path: string, status: number) =>
  server.use(
    http[method](`${API}${path}`, () =>
      status === 0
        ? HttpResponse.error()
        : HttpResponse.json({ status, code: "FALLO" }, { status }),
    ),
  );

describe("la API falla al abrir la aplicación", () => {
  it.each([
    ["al renovar", "post", "/auth/refresh", 500],
    ["al renovar", "post", "/auth/refresh", 503],
    ["al renovar", "post", "/auth/refresh", 429],
    ["al renovar", "post", "/auth/refresh", 0],
    ["al cargar el perfil", "get", "/auth/me", 500],
    ["al cargar el perfil", "get", "/auth/me", 502],
    ["al cargar el perfil", "get", "/auth/me", 0],
  ] as const)("%s (%s %s → %i): no va al login, y al reintentar entra", async (...failure) => {
    const [, method, path, status] = failure;
    fail(method, path, status);
    const { router } = renderApp("/profile", { signedInAs: ADMIN });

    expect(await screen.findByRole("alert")).toHaveTextContent("No se ha cerrado tu sesión");
    expect(router.state.location.pathname).toBe("/profile");
    expect(backend.state.cookie).not.toBeNull();

    server.resetHandlers();
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("heading", { name: "Perfil" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("si al reintentar la API ya la rechaza con 401, entonces sí va al login", async () => {
    fail("post", "/auth/refresh", 500);
    const { router } = renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByRole("alert");

    server.resetHandlers();
    backend.state.cookie = null;
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("un 401 genuino en el perfil, también con el token recién renovado, la cierra", async () => {
    fail("get", "/auth/me", 401);
    const { router } = renderApp("/profile", { signedInAs: ADMIN });

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
});

describe("la API falla con la aplicación abierta", () => {
  it.each([500, 503, 0])("al renovar un token caducado (%i): la sesión sigue", async (status) => {
    const { router, services } = renderApp("/", { signedInAs: ADMIN });
    await screen.findByRole("heading", { name: "Panel" });

    backend.expireAccessTokens();
    fail("post", "/auth/refresh", status);
    await expect(services.api.request("/users")).rejects.toMatchObject({ status });

    expect(services.session.getState().status).toBe("authenticated");
    expect(router.state.location.pathname).toBe("/");
  });
});
