import { useQuery } from "@tanstack/react-query";
import { FALLBACK_AUTH_CONFIG, type AuthConfig } from "@/lib/api/types";
import { useApi, useAuth } from "./hooks";

/** Clave de caché de `GET /auth/config`: es pública, así que sobrevive al cierre de sesión. */
export const AUTH_CONFIG_KEY = ["auth", "config"] as const;

export interface AuthConfigState {
  config: AuthConfig;
  /** Todavía no hay respuesta (ni error): las rutas condicionales esperan en vez de redirigir. */
  isLoading: boolean;
  /** No se pudo leer: se usa la configuración mínima (solo iniciar sesión). */
  failed: boolean;
}

/**
 * `GET /auth/config` al arrancar y al recuperar el foco (si pasaron más de 5 s): qué pantallas existen (registro,
 * recuperar y cambiar contraseña). El registro es un ajuste que un superadministrador puede cambiar en cualquier
 * momento, así que no se da por bueno para siempre. Si la red falla, la app no se rompe: asume solo login.
 */
export function useAuthConfig(): AuthConfigState {
  const api = useApi();
  const { capabilities } = useAuth();
  const query = useQuery({
    queryKey: AUTH_CONFIG_KEY,
    queryFn: ({ signal }) => api.request<AuthConfig>("/auth/config", { signal }),
    staleTime: 5_000,
    refetchOnWindowFocus: true,
    retry: 1,
    retryDelay: 400,
  });
  const config = query.data ?? FALLBACK_AUTH_CONFIG;
  return {
    // Sin respuesta de la API no se ofrece nada más que entrar, sea cual sea el proveedor.
    config:
      query.data && capabilities.resetsPasswordItself ? { ...config, passwordReset: true } : config,
    isLoading: query.isPending,
    failed: query.isError,
  };
}
