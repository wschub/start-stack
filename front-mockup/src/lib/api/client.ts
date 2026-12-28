import { i18n } from "@/i18n";
import { ApiError, networkError, toApiError } from "./errors";
import { serializeListParams, type ListParams, type Page } from "./list-params";

/** Lo que el cliente necesita de la autenticación; la implementa un adaptador (p. ej. JWT). */
export interface TokenSource {
  /** El access token actual, si hay sesión. Asíncrono: un proveedor puede renovarlo antes de entregarlo. */
  getAccessToken(): Promise<string | null>;
  /** Renueva la sesión y devuelve el nuevo access token, o `null` si ya no hay sesión. */
  refresh(): Promise<string | null>;
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens: TokenSource;
  /** Se llama cuando la sesión caducó y no se pudo renovar (para volver al login). */
  onSessionExpired?: () => void;
  /** Se llama ante cualquier 403: los permisos pudieron cambiar (la sesión los refresca). */
  onForbidden?: () => void;
  fetch?: typeof fetch;
  /** `include` solo si la API usa cookies: exige que su CORS admita credenciales. Por defecto, sin ellas. */
  credentials?: RequestCredentials;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: URLSearchParams;
  signal?: AbortSignal;
}

export interface ApiClient {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  /** `GET` de un listado con el contrato de `docs/list-contract.md`. */
  list<T>(path: string, params?: ListParams, signal?: AbortSignal): Promise<Page<T>>;
}

/**
 * Cliente de la API con tipos escritos a mano. Pone el `Authorization: Bearer`, y ante un 401
 * renueva la sesión (una sola vez, compartida por todas las peticiones en vuelo) y repite la
 * petición; si no se puede renovar, avisa con `onSessionExpired`.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((...args) => fetch(...args));

  async function send(path: string, init: RequestOptions, token: string | null): Promise<Response> {
    const query = init.query?.toString();
    const headers = new Headers({ Accept: "application/json" });
    // Las etiquetas de permisos y los mensajes de la API salen en el idioma actual de la interfaz.
    headers.set("Accept-Language", i18n.resolvedLanguage ?? "es");
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    try {
      return await doFetch(`${options.baseUrl}${path}${query ? `?${query}` : ""}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal,
        credentials: options.credentials ?? "omit",
      });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
      throw networkError(cause);
    }
  }

  async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
    let token = await options.tokens.getAccessToken();
    let response = await send(path, init, token);

    if (response.status === 401) {
      token = await options.tokens.refresh();
      if (token === null) {
        options.onSessionExpired?.();
        throw await toApiError(response);
      }
      response = await send(path, init, token);
      if (response.status === 401) options.onSessionExpired?.();
    }

    if (response.status === 403) options.onForbidden?.();
    if (!response.ok) throw await toApiError(response);
    // 204, y los 202 sin cuerpo (p. ej. «te hemos enviado instrucciones»): no hay nada que leer.
    if (response.status === 204) return undefined as T;
    try {
      const text = await response.text();
      if (text === "" && response.status === 202) return undefined as T;
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "The API returned an invalid response",
      );
    }
  }

  return {
    request,
    list: <T>(path: string, params?: ListParams, signal?: AbortSignal) =>
      request<Page<T>>(path, { query: serializeListParams(params), signal }),
  };
}
