import { useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { useServices, useSession } from "@/app/hooks";
import { restoreSession } from "../session-actions";

/** Restaura la sesión al cargar (refresh silencioso) y vacía la caché de datos cuando se cierra. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const services = useServices();
  const status = useSession((state) => state.status);
  const queryClient = useQueryClient();

  useEffect(() => {
    // En StrictMode el efecto corre dos veces; el refresh es single-flight, así que es una sola petición.
    void restoreSession(services);
  }, [services]);

  useEffect(() => {
    if (status === "anonymous") queryClient.clear();
  }, [status, queryClient]);

  return children;
}
