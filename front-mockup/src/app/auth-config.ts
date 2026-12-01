import { useQuery } from "@tanstack/react-query";
import { FALLBACK_AUTH_CONFIG, type AuthConfig } from "@/lib/api/types";
import { useApi } from "./hooks";

export interface AuthConfigState {
  config: AuthConfig;
  /** Todavía no hay respuesta (ni error): las rutas condicionales esperan en vez de redirigir. */
  isLoading: boolean;
  /** No se pudo leer: se usa la configuración mínima (solo iniciar sesión). */
  failed: boolean;
}

/**
 * `GET /auth/config`, una vez al arrancar y en caché para siempre: qué pantallas existen (registro,
 * recuperar y cambiar contraseña). Si la red falla, la app no se rompe: asume solo login.
 */
export function useAuthConfig(): AuthConfigState {
  const api = useApi();
  const query = useQuery({
    queryKey: ["auth", "config"],
    queryFn: ({ signal }) => api.request<AuthConfig>("/auth/config", { signal }),
    staleTime: Infinity,
    retry: 1,
    retryDelay: 400,
  });
  return {
    config: query.data ?? FALLBACK_AUTH_CONFIG,
    isLoading: query.isPending,
    failed: query.isError,
  };
}
