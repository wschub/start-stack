import { mutate } from "@/lib/api/mutate";
import type { UserListItem } from "@/lib/api/types";
import type { UserStatus } from "./resource";

/** Lo único de cada persona que llega al navegador. */
export type UserRow = Pick<
  UserListItem,
  "publicId" | "email" | "firstName" | "lastName" | "status" | "roles" | "createdAt"
>;

export interface NewUser {
  email: string;
  firstName: string;
  lastName: string;
  roleIds: string[];
}

/** Las rutas de usuarios de `src/server/api-routes.ts`. */
export const usersApi = {
  /** El enlace solo viene si quien da el alta es superadministrador. Quien lo tenga puede fijar la contraseña. */
  async create(input: NewUser): Promise<string | undefined> {
    const response = await mutate("POST", "/api/users", { body: input });
    return ((await response.json()) as { passwordResetLink?: string }).passwordResetLink;
  },
  update: (id: string, body: { firstName: string; lastName: string }) =>
    mutate("PATCH", `/api/users/${id}`, { body }),
  setStatus: (id: string, status: UserStatus) =>
    mutate("PATCH", `/api/users/${id}/status`, { body: { status } }),
  setRoles: (id: string, roleIds: string[]) =>
    mutate("PUT", `/api/users/${id}/roles`, { body: { roleIds } }),
};
