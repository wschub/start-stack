import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createServices } from "@/app/services";
import { ApiError } from "@/lib/api/errors";
import type { Page, UserListItem } from "@/lib/api";
import { server } from "../setup";
import { ADMIN, API, backend, USERS } from "../msw/backend";

async function signedIn() {
  const services = createServices({ baseUrl: API });
  await services.auth.login({ email: ADMIN.email, password: ADMIN.password });
  return services;
}

describe("cliente de la API", () => {
  it("pone el Bearer, serializa el listado y devuelve data y meta", async () => {
    const { api } = await signedIn();

    const page = await api.list<UserListItem>("/users", {
      page: 1,
      pageSize: 2,
      filter: { status: "ACTIVE" },
    });

    expect(page.meta).toEqual({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
    expect(page.data).toHaveLength(2);
    expect(backend.state.requests.at(-1)?.search).toBe(
      "?page=1&pageSize=2&filter%5Bstatus%5D=ACTIVE",
    );
  });

  it("normaliza un error de validación: status, code y errors[{field, code}]", async () => {
    server.use(
      http.get(`${API}/users`, () =>
        HttpResponse.json(
          {
            type: "about:blank",
            status: 400,
            code: "VALIDATION_ERROR",
            detail: "Invalid",
            errors: [{ field: "sort", code: "invalid_value" }, { nope: 1 }],
          },
          { status: 400, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    const { api } = await signedIn();

    const error = await api.list("/users", { sort: [{ field: "x" }] }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    expect((error as ApiError).errors).toEqual([{ field: "sort", code: "invalid_value" }]);
    expect((error as ApiError).fieldErrors("sort")).toHaveLength(1);
  });

  it("un error sin cuerpo JSON (un proxy) también se normaliza", async () => {
    server.use(http.get(`${API}/users`, () => new HttpResponse("bad gateway", { status: 502 })));
    const { api } = await signedIn();

    await expect(api.list("/users")).rejects.toMatchObject({
      status: 502,
      code: "HTTP_502",
      errors: [],
    });
  });

  it("sin red: NETWORK_ERROR con status 0", async () => {
    server.use(http.get(`${API}/users`, () => HttpResponse.error()));
    const { api } = await signedIn();

    await expect(api.list("/users")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("ante un 401 renueva la sesión y repite la petición una vez", async () => {
    const { api } = await signedIn();
    backend.expireAccessTokens();

    const page: Page<UserListItem> = await api.list("/users", { pageSize: 1 });

    expect(page.meta.total).toBe(USERS.length);
    expect(backend.state.refreshCalls).toBe(1);
  });

  it("varios 401 a la vez comparten UNA renovación (single-flight) y todos terminan bien", async () => {
    const { api } = await signedIn();
    backend.expireAccessTokens();
    backend.state.refreshDelayMs = 20;

    const results = await Promise.all([
      api.list("/users", { pageSize: 1 }),
      api.list("/users", { pageSize: 1, filter: { status: "ACTIVE" } }),
      api.list("/roles", { pageSize: 1 }),
      api.list("/users", { pageSize: 1, filter: { status: "INACTIVE" } }),
    ]);

    expect(results.map((r) => r.meta.total)).toEqual([7, 5, 3, 2]);
    expect(backend.state.refreshCalls).toBe(1);
  });

  it("si no se puede renovar, avisa de que la sesión caducó y falla con el 401", async () => {
    const onExpired = vi.fn();
    const services = createServices({ baseUrl: API });
    const { createApiClient } = await import("@/lib/api/client");
    const api = createApiClient({
      baseUrl: API,
      tokens: services.auth,
      onSessionExpired: onExpired,
    });
    // Nunca hubo sesión: la petición da 401 y el refresh (sin cookie) también.

    await expect(api.list("/users")).rejects.toMatchObject({ status: 401 });
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it("un 403 de permisos no renueva ni cierra la sesión", async () => {
    const services = createServices({ baseUrl: API });
    await services.auth.login({ email: "soporte@example.com", password: "soporte-password" });

    await expect(services.api.list("/roles")).rejects.toMatchObject({ status: 403 });
    expect(backend.state.refreshCalls).toBe(0);
  });
});
