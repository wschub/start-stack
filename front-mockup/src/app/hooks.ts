import { use } from "react";
import { useStore } from "zustand";
import { can, hasRole, type SessionState } from "@/features/auth/session-store";
import { ServicesContext } from "./context";
import type { Services } from "./services";

export function useServices(): Services {
  const services = use(ServicesContext);
  if (!services) throw new Error("Falta <ServicesProvider> por encima de este componente.");
  return services;
}

export const useApi = () => useServices().api;
export const useAuth = () => useServices().auth;

/** Lee una parte del estado de la sesión. */
export function useSession<T>(selector: (state: SessionState) => T): T {
  return useStore(useServices().session, selector);
}

/** `can("users:read")`: para ocultar o mostrar partes de la interfaz según los permisos. */
export function useCan(): (permission: string) => boolean {
  const permissions = useSession((state) => state.permissions);
  return (permission) => can({ permissions }, permission);
}

export function useHasRole(): (role: string) => boolean {
  const roles = useSession((state) => state.roles);
  return (role) => hasRole({ roles }, role);
}
