import { createStore, type StoreApi } from "zustand/vanilla";
import type { MeResponse, User } from "@/lib/api/types";

/** `unavailable`: no se pudo saber si hay sesión (sin red, API caída). No es lo mismo que no tenerla. */
export type SessionStatus = "loading" | "authenticated" | "anonymous" | "unavailable";

export interface SessionState {
  status: SessionStatus;
  user: User | null;
  roles: string[];
  permissions: string[];
  setSession(me: MeResponse): void;
  /** Actualiza solo los datos del usuario (p. ej. tras editar el perfil); roles y permisos no cambian. */
  setUser(user: User): void;
  clear(): void;
  /** Vuelve a «loading», para intentar otra vez restaurar la sesión. */
  restart(): void;
  /** No se pudo restaurar. Solo cuenta si aún se estaba intentando: si no, ya se sabe la respuesta. */
  fail(): void;
}

/** El store de la sesión: quién es, con qué roles y permisos. Empieza en «loading» hasta restaurar la sesión. */
export function createSessionStore(): StoreApi<SessionState> {
  return createStore<SessionState>((set) => ({
    status: "loading",
    user: null,
    roles: [],
    permissions: [],
    setSession: (me) =>
      set({
        status: "authenticated",
        user: me.user,
        roles: me.roles,
        permissions: me.permissions,
      }),
    setUser: (user) => set({ user }),
    clear: () => set({ status: "anonymous", user: null, roles: [], permissions: [] }),
    restart: () => set({ status: "loading" }),
    fail: () => set((state) => (state.status === "loading" ? { status: "unavailable" } : state)),
  }));
}

/** ¿Tiene el permiso (p. ej. `users:read`)? SUPER_ADMIN recibe todos desde la API. */
export function can(state: Pick<SessionState, "permissions">, permission: string): boolean {
  return state.permissions.includes(permission);
}

export function hasRole(state: Pick<SessionState, "roles">, role: string): boolean {
  return state.roles.includes(role);
}
