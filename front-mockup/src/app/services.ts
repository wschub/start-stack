import { apiUrl } from "@/config";
import { createJwtAuthProvider } from "@/features/auth/adapters/jwt-auth-provider";
import type { AuthProvider } from "@/features/auth/auth-provider";
import { createSessionStore, type SessionState } from "@/features/auth/session-store";
import { refreshSession } from "@/features/auth/session-actions";
import { createApiClient, type ApiClient } from "@/lib/api/client";
import type { StoreApi } from "zustand/vanilla";

/** Lo que comparte la aplicación entera: autenticación, cliente de la API y sesión. */
export interface Services {
  auth: AuthProvider;
  api: ApiClient;
  session: StoreApi<SessionState>;
}

/** Compone los servicios con el adaptador JWT. Los tests pasan otro `fetch` o su propio `baseUrl`. */
export function createServices(options: { baseUrl?: string; fetch?: typeof fetch } = {}): Services {
  const baseUrl = options.baseUrl ?? apiUrl();
  const session = createSessionStore();
  const auth = createJwtAuthProvider({ baseUrl, fetch: options.fetch });
  const services = { auth, session } as Services;
  const api = createApiClient({
    baseUrl,
    tokens: auth,
    fetch: options.fetch,
    onSessionExpired: () => session.getState().clear(),
    // Un 403 puede significar que los permisos cambiaron desde que se leyó /auth/me.
    onForbidden: () => void refreshSession(services),
  });
  services.api = api;
  return services;
}
