import { ApiError, networkError, toApiError } from "@/lib/api/errors";
import type { LoginResponse, RefreshResponse } from "@/lib/api/types";
import type { AuthProvider, Credentials } from "../auth-provider";

/** Cabecera que exige el backend en /auth/refresh y /auth/logout (defensa CSRF); vale cualquier valor. */
export const CSRF_HEADER = "X-CSRF-Protection";

export interface JwtAuthOptions {
  baseUrl: string;
  fetch?: typeof fetch;
}

/**
 * Adaptador JWT del backend (las cuatro arquitecturas exponen las mismas rutas):
 *
 * - `POST /auth/login` → `{ accessToken, user }` y la cookie `refresh_token`.
 * - `POST /auth/refresh` y `POST /auth/logout`: se autentican con esa cookie (`HttpOnly`, `Path=/auth`,
 *   por eso `credentials: "include"`) y exigen la cabecera `X-CSRF-Protection`.
 *
 * El access token vive solo en memoria (nunca en localStorage). La renovación es *single-flight*:
 * las llamadas simultáneas comparten una sola petición, porque el refresh token rota en cada uso y
 * una segunda petición con la cookie vieja se tomaría por reutilización.
 */
export function createJwtAuthProvider(options: JwtAuthOptions): AuthProvider {
  const doFetch = options.fetch ?? ((...args) => fetch(...args));
  let accessToken: string | null = null;
  let inflight: Promise<string | null> | null = null;

  async function post(path: string, init: { body?: unknown; csrf?: boolean }): Promise<Response> {
    const headers = new Headers({ Accept: "application/json" });
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    if (init.csrf) headers.set(CSRF_HEADER, "1");
    try {
      return await doFetch(`${options.baseUrl}${path}`, {
        method: "POST",
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        credentials: "include",
      });
    } catch (cause) {
      throw networkError(cause);
    }
  }

  async function renew(): Promise<string | null> {
    const response = await post("/auth/refresh", { csrf: true });
    if (response.ok) {
      const body = (await response.json()) as RefreshResponse;
      accessToken = body.accessToken;
      return accessToken;
    }
    accessToken = null;
    // 401/403: no hay sesión (cookie ausente, caducada, reutilizada o cuenta inactiva).
    if (response.status === 401 || response.status === 403) return null;
    // Cualquier otro fallo (5xx, 429): no es «sin sesión»; se propaga para no cerrarla por un fallo transitorio.
    throw await toApiError(response);
  }

  return {
    getAccessToken: () => accessToken,

    adoptAccessToken(token: string) {
      accessToken = token;
    },

    refresh() {
      inflight ??= renew().finally(() => {
        inflight = null;
      });
      return inflight;
    },

    async login(credentials: Credentials) {
      const response = await post("/auth/login", { body: credentials });
      if (!response.ok) throw await toApiError(response);
      const body = (await response.json()) as LoginResponse;
      accessToken = body.accessToken;
      return body;
    },

    async logout() {
      try {
        await post("/auth/logout", { csrf: true });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      } finally {
        accessToken = null;
      }
    },
  };
}
