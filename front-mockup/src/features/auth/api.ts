import type { Services } from "@/app/services";
import type { RefreshResponse, User } from "@/lib/api/types";

/** Los endpoints de cuenta (registro, recuperación, perfil y cambio de contraseña). */
export type ResetMethod = "link" | "code";

export const registerAccount = (
  { api }: Services,
  body: { email: string; password: string; firstName: string; lastName: string; locale?: string },
) => api.request<{ user: User }>("/auth/register", { method: "POST", body });

export const requestPasswordReset = (
  { api }: Services,
  body: { email: string; method: ResetMethod },
) => api.request<void>("/auth/password/forgot", { method: "POST", body });

export const resetPassword = (
  { api }: Services,
  body: { token: string; password: string } | { email: string; code: string; password: string },
) => api.request<void>("/auth/password/reset", { method: "POST", body });

export const updateProfile = (
  { api }: Services,
  body: { firstName: string; lastName: string; locale: string },
) => api.request<{ user: User }>("/auth/me", { method: "PATCH", body });

/** Cambia la contraseña y adopta el access token nuevo (el servidor cerró las demás sesiones). */
export async function changePassword(
  services: Services,
  body: { currentPassword: string; newPassword: string },
): Promise<void> {
  const session = await services.api.request<RefreshResponse>("/auth/password/change", {
    method: "POST",
    body,
  });
  services.auth.adoptAccessToken(session.accessToken);
}
