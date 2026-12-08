import { describe, expect, it } from "vitest";
import { createServices } from "@/app/services";
import { createJwtAuthProvider } from "@/features/auth/adapters/jwt-auth-provider";
import type { AuthProviderOptions } from "@/features/auth/auth-provider";
import { ADMIN, API, backend } from "../msw/backend";

const api: AuthProviderOptions["api"] = () => createServices({ baseUrl: API }).api;
const provider = () => createJwtAuthProvider({ baseUrl: API, api });

describe("adaptador JWT", () => {
  it("login: deja el access token en memoria y devuelve el usuario", async () => {
    const auth = provider();
    await expect(auth.getAccessToken()).resolves.toBeNull();

    const response = await auth.login({ email: ADMIN.email, password: ADMIN.password });

    expect(response.user.email).toBe(ADMIN.email);
    await expect(auth.getAccessToken()).resolves.toBe(response.accessToken);
  });

  it("login con credenciales malas: ApiError INVALID_CREDENTIALS y sin token", async () => {
    const auth = provider();

    await expect(auth.login({ email: ADMIN.email, password: "mala" })).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
    await expect(auth.getAccessToken()).resolves.toBeNull();
  });

  it("refresh y logout envían X-CSRF-Protection y credentials: include (la cookie HttpOnly)", async () => {
    backend.signInCookie(ADMIN);
    const calls: { url: string; credentials?: RequestCredentials; csrf: string | null }[] = [];
    const spy: typeof fetch = (input, init) => {
      calls.push({
        url: String(input),
        credentials: init?.credentials,
        csrf: new Headers(init?.headers).get("X-CSRF-Protection"),
      });
      return fetch(input, init);
    };
    const auth = createJwtAuthProvider({ baseUrl: API, fetch: spy, api });

    await expect(auth.refresh()).resolves.toMatch(/^access-/);
    await auth.logout();

    expect(calls.map((c) => c.url)).toEqual([`${API}/auth/refresh`, `${API}/auth/logout`]);
    for (const call of calls) {
      expect(call.credentials).toBe("include");
      expect(call.csrf).toBeTruthy();
    }
  });

  it("sin la cabecera CSRF el backend rechaza el refresh (así que no se puede olvidar)", async () => {
    backend.signInCookie(ADMIN);
    const response = await fetch(`${API}/auth/refresh`, { method: "POST", credentials: "include" });
    expect(response.status).toBe(403);
  });

  it("refresh sin cookie de sesión: null (no hay sesión), sin lanzar", async () => {
    await expect(provider().refresh()).resolves.toBeNull();
  });

  it("refresh single-flight: diez llamadas simultáneas hacen una sola petición", async () => {
    backend.signInCookie(ADMIN);
    backend.state.refreshDelayMs = 20;
    const auth = provider();

    const tokens = await Promise.all(Array.from({ length: 10 }, () => auth.refresh()));

    expect(backend.state.refreshCalls).toBe(1);
    expect(new Set(tokens).size).toBe(1);
  });

  it("tras terminar, una nueva llamada vuelve a renovar (no se queda con la promesa vieja)", async () => {
    backend.signInCookie(ADMIN);
    const auth = provider();

    await auth.refresh();
    await auth.refresh();

    expect(backend.state.refreshCalls).toBe(2);
  });

  it("un fallo transitorio (500) no se confunde con «sin sesión»: se propaga", async () => {
    backend.signInCookie(ADMIN);
    backend.state.refreshFailure = 500;

    await expect(provider().refresh()).rejects.toMatchObject({ status: 500 });
  });

  it("logout: descarta el token en memoria y cierra la sesión del servidor", async () => {
    const auth = provider();
    await auth.login({ email: ADMIN.email, password: ADMIN.password });

    await auth.logout();

    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(backend.state.cookie).toBeNull();
    await expect(auth.refresh()).resolves.toBeNull();
  });
});
