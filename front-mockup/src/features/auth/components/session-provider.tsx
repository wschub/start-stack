import { hashKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { AUTH_CONFIG_KEY } from "@/app/auth-config";
import { useServices, useSession } from "@/app/hooks";
import { refreshSession, restoreSession } from "../session-actions";

/** Restaura la sesión al cargar (refresh silencioso) y vacía la caché de datos cuando se cierra. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const services = useServices();
  const status = useSession((state) => state.status);
  const queryClient = useQueryClient();

  useEffect(() => {
    // En StrictMode el efecto corre dos veces; el refresh es single-flight, así que es una sola petición.
    void restoreSession(services);
  }, [services]);

  // Permisos frescos: al volver a la ventana se relee /auth/me (si pasaron más de 5 s desde la última).
  // El backend aplica los cambios de roles al instante; sin esto `can()` seguiría con lo cacheado.
  useQuery({
    queryKey: ["auth", "me"],
    enabled: status === "authenticated",
    staleTime: 5_000,
    refetchOnWindowFocus: true,
    // La sesión ya cargó /auth/me al entrar: se parte de ese momento, sin pedirlo otra vez.
    initialData: null,
    initialDataUpdatedAt: () => Date.now(),
    queryFn: async () => {
      await refreshSession(services);
      return null;
    },
  });

  useEffect(() => {
    if (status !== "anonymous") return;
    // Todo menos `/auth/config`: es pública y el login puede estar esperándola. Vaciar la caché entera la
    // cancelaba a medio camino y el login se quedaba sin los enlaces de recuperar y de crear cuenta.
    const publicConfig = hashKey(AUTH_CONFIG_KEY);
    queryClient.removeQueries({ predicate: (query) => query.queryHash !== publicConfig });
    queryClient.getMutationCache().clear();
  }, [status, queryClient]);

  return children;
}
