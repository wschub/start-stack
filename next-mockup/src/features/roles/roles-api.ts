import { mutate } from "@/lib/api/mutate";
import type { Role } from "@/lib/api/types";

/** Lo único de cada rol que llega al navegador. */
export type RoleRow = Omit<Role, "updatedAt">;

export interface RoleInput {
  name: string;
  description: string | null;
  permissions: string[];
}

/** Las rutas de roles de `src/server/api-routes.ts`. */
export const rolesApi = {
  create: (body: Omit<RoleInput, "permissions"> & Partial<RoleInput>) =>
    mutate("POST", "/api/roles", { body }),
  update: (id: string, body: Partial<RoleInput>) => mutate("PATCH", `/api/roles/${id}`, { body }),
  remove: (id: string) => mutate("DELETE", `/api/roles/${id}`),
};
