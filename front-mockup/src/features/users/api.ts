import type { ApiClient } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import type { UserStatus } from "./resource";

export interface CreateUserInput {
  email: string;
  /** Solo si la contraseña inicial la pone el administrador. */
  password?: string;
  firstName: string;
  lastName: string;
  roleIds: string[];
}

/** El enlace solo viene cuando cada persona elige su contraseña y quien la crea es superadministrador. */
export interface CreateUserResponse {
  user: User;
  passwordResetLink?: string;
}

export interface UpdateUserInput {
  firstName?: string;
  lastName?: string;
}

/** Las rutas de usuarios del backend (hex-mockup/src/modules/users/presentation/routes). */
export const usersApi = {
  get: (api: ApiClient, id: string) => api.request<{ user: User }>(`/users/${id}`),
  create: (api: ApiClient, input: CreateUserInput) =>
    api.request<CreateUserResponse>("/users", { method: "POST", body: input }),
  update: (api: ApiClient, id: string, input: UpdateUserInput) =>
    api.request<{ user: User }>(`/users/${id}`, { method: "PATCH", body: input }),
  changeStatus: (api: ApiClient, id: string, status: UserStatus) =>
    api.request<{ user: User }>(`/users/${id}/status`, { method: "PATCH", body: { status } }),
};
