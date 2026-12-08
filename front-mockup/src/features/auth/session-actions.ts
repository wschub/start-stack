import type { Services } from "@/app/services";
import { ApiError } from "@/lib/api/errors";
import type { MeResponse } from "@/lib/api/types";
import { applyProfileLanguage } from "@/i18n/profile-language";
import type { Credentials } from "./auth-provider";

/** La sesión terminó sin que nadie la cerrara: se lo dice al proveedor y vuelve a anónimo. */
export function endSession({ auth, session }: Services): void {
  auth.endSession();
  session.getState().clear();
}

const isInactive = (error: unknown) =>
  error instanceof ApiError && error.code === "ACCOUNT_INACTIVE";

/** Pide el perfil con roles y permisos y lo deja en el store. */
export async function loadSession({ api, session }: Services): Promise<void> {
  const me = await api.request<MeResponse>("/auth/me");
  session.getState().setSession(me);
}

let refreshing: Promise<void> | null = null;

/**
 * Vuelve a leer `/auth/me` y actualiza usuario, roles y permisos, sin pasar por «loading». El backend
 * aplica los cambios de roles al instante, pero `can()` usa lo cacheado: esto lo pone al día (al volver
 * a la ventana, ante un 403 y cuando alguien edita sus propios roles). Las llamadas simultáneas
 * comparten una sola petición. Un fallo se ignora (la sesión seguiría con lo que tenía), salvo que la cuenta
 * se haya desactivado: ahí se cierra, porque el backend responde 403 y no llegará un 401 que lo haga.
 */
export function refreshSession(services: Services): Promise<void> {
  if (services.session.getState().status !== "authenticated") return Promise.resolve();
  refreshing ??= loadSession(services)
    .catch((error: unknown) => {
      if (isInactive(error)) endSession(services);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Al abrir la aplicación: renueva en silencio con la cookie; sin sesión, queda como anónimo. */
export async function restoreSession(services: Services): Promise<void> {
  try {
    const token = await services.auth.refresh();
    if (token === null) return services.session.getState().clear();
    await loadSession(services);
  } catch (error) {
    if (isInactive(error)) return endSession(services);
    // Sin red o con la API caída: se muestra el login en vez de quedarse cargando. La sesión no ha terminado.
    services.session.getState().clear();
  }
}

export async function login(services: Services, credentials: Credentials): Promise<void> {
  await services.auth.login(credentials);
  try {
    await loadSession(services);
  } catch (error) {
    // El proveedor puede admitir una cuenta que la API tiene desactivada.
    if (isInactive(error)) services.auth.endSession();
    throw error;
  }
  const user = services.session.getState().user;
  if (user) applyProfileLanguage(user.locale);
}

export async function logout(services: Services): Promise<void> {
  await services.auth.logout();
  services.session.getState().clear();
}
