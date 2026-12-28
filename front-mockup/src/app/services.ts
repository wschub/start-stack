import { apiUrl } from "@/config";
import type { AuthProvider, AuthProviderFactory } from "@/features/auth/auth-provider";
import { createAuthProvider } from "@/features/auth/create-auth-provider";
import { createSessionStore, type SessionState } from "@/features/auth/session-store";
import { endSession, refreshSession } from "@/features/auth/session-actions";
import { createApiClient, type ApiClient } from "@/lib/api/client";
import type { StoreApi } from "zustand/vanilla";

/** Lo que comparte la aplicación entera: autenticación, cliente de la API y sesión. */
export interface Services {
  auth: AuthProvider;
  api: ApiClient;
  session: StoreApi<SessionState>;
}

/** Compone los servicios. Los tests pasan otro `fetch`, su propio `baseUrl` u otro proveedor. */
export function createServices(
  options: { baseUrl?: string; fetch?: typeof fetch; createAuth?: AuthProviderFactory } = {},
): Services {
  const baseUrl = options.baseUrl ?? apiUrl();
  const session = createSessionStore();
  const services = { session } as Services;
  const auth = (options.createAuth ?? createAuthProvider)({
    baseUrl,
    fetch: options.fetch,
    api: () => services.api,
  });
  services.auth = auth;
  auth.onSessionEnded(() => session.getState().clear());
  const api = createApiClient({
    baseUrl,
    tokens: auth,
    fetch: options.fetch,
    credentials: auth.usesCookies ? "include" : "omit",
    onSessionExpired: () => endSession(services),
    // Un 403 puede significar que los permisos cambiaron desde que se leyó /auth/me.
    onForbidden: () => void refreshSession(services),
  });
  services.api = api;
  return services;
}
