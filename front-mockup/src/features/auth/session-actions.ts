import type { Services } from "@/app/services";
import type { MeResponse } from "@/lib/api/types";
import { applyProfileLanguage } from "@/i18n/profile-language";
import type { Credentials } from "./auth-provider";

/** Pide el perfil con roles y permisos y lo deja en el store. */
export async function loadSession({ api, session }: Services): Promise<void> {
  const me = await api.request<MeResponse>("/auth/me");
  session.getState().setSession(me);
}

/** Al abrir la aplicación: renueva en silencio con la cookie; sin sesión, queda como anónimo. */
export async function restoreSession(services: Services): Promise<void> {
  try {
    const token = await services.auth.refresh();
    if (token === null) return services.session.getState().clear();
    await loadSession(services);
  } catch {
    // Sin red o con la API caída: se muestra el login en vez de quedarse cargando.
    services.session.getState().clear();
  }
}

export async function login(services: Services, credentials: Credentials): Promise<void> {
  await services.auth.login(credentials);
  await loadSession(services);
  const user = services.session.getState().user;
  if (user) applyProfileLanguage(user.locale);
}

export async function logout(services: Services): Promise<void> {
  await services.auth.logout();
  services.session.getState().clear();
}
