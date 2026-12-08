import type { Services } from "@/app/services";
import type { User } from "@/lib/api/types";
import type { NewAccount, PasswordChange, PasswordReset, ResetMethod } from "./auth-provider";

export type { ResetMethod };

/** Las operaciones de cuenta pasan por el proveedor de identidad; el perfil es de la API. */
export const registerAccount = ({ auth }: Services, account: NewAccount) => auth.register(account);

export const requestPasswordReset = (
  { auth }: Services,
  request: { email: string; method: ResetMethod },
) => auth.requestPasswordReset(request);

export const resetPassword = ({ auth }: Services, reset: PasswordReset) =>
  auth.resetPassword(reset);

export const updateProfile = (
  { api }: Services,
  body: { firstName: string; lastName: string; locale: string },
) => api.request<{ user: User }>("/auth/me", { method: "PATCH", body });

export const changePassword = ({ auth }: Services, change: PasswordChange) =>
  auth.changePassword(change);
