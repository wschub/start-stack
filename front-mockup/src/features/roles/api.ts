import type { ApiClient } from "@/lib/api/client";
import type { PermissionGroup, Role } from "@/lib/api/types";

export interface RoleInput {
  name: string;
  description: string | null;
  permissions: string[];
}

/** Las rutas de roles y permisos del backend (hex-mockup/src/modules/auth/presentation/routes/roles.routes.ts). */
export const rolesApi = {
  create: (api: ApiClient, input: RoleInput) =>
    api.request<{ role: Role }>("/roles", { method: "POST", body: input }),
  update: (api: ApiClient, id: string, input: Partial<RoleInput>) =>
    api.request<{ role: Role }>(`/roles/${id}`, { method: "PATCH", body: input }),
  remove: (api: ApiClient, id: string) => api.request<void>(`/roles/${id}`, { method: "DELETE" }),
  permissions: (api: ApiClient, signal?: AbortSignal) =>
    api.request<{ groups: PermissionGroup[] }>("/permissions", { signal }),
  /** Reemplaza TODOS los roles del usuario (`roles:assign`). */
  setUserRoles: (api: ApiClient, userId: string, roleIds: string[]) =>
    api.request<{ roles: string[]; permissions: string[] }>(`/users/${userId}/roles`, {
      method: "PUT",
      body: { roleIds },
    }),
};
