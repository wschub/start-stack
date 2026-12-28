import { useTranslation } from "react-i18next";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuthConfig } from "@/app/auth-config";
import type { AuthConfig } from "@/lib/api/types";
import { useCan, useHasRole, useServices, useSession } from "@/app/hooks";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { retryRestore } from "../session-actions";

function SessionLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6" aria-busy="true">
      <Skeleton className="h-24 w-full max-w-sm" />
    </div>
  );
}

/** No se pudo saber si hay sesión: se explica y se deja reintentar, sin mandar al login a quien quizá la tiene. */
function SessionUnavailable() {
  const { t } = useTranslation();
  const services = useServices();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t("auth.unavailable.title")}</h1>
      <p role="alert" className="text-muted-foreground">
        {t("auth.unavailable.description")}
      </p>
      <Button onClick={() => void retryRestore(services)}>{t("auth.unavailable.retry")}</Button>
    </main>
  );
}

export const CHANGE_PASSWORD_PATH = "/change-password";

/** Ruta que exige sesión: sin ella, al login (recordando a dónde iba). */
export function RequireAuth() {
  const status = useSession((state) => state.status);
  const location = useLocation();

  // `mustChangePassword` ausente = false (Firebase no tiene la marca).
  const mustChange = useSession((state) => state.user?.mustChangePassword === true);

  if (status === "loading") return <SessionLoading />;
  if (status === "unavailable") return <SessionUnavailable />;
  if (status === "anonymous") return <Navigate to="/login" state={{ from: location }} replace />;
  // Con la marca, TODA ruta protegida lleva a la pantalla de cambio (salvo ella misma).
  if (mustChange && location.pathname !== CHANGE_PASSWORD_PATH) {
    return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  }
  return <Outlet />;
}

/**
 * Ruta que solo existe si el backend admite esa función (`GET /auth/config`): registro, recuperar
 * contraseña… Mientras se lee la configuración espera; si no está activa (o no se pudo leer), al login.
 */
export function RequireAuthConfig({ flag }: { flag: Exclude<keyof AuthConfig, "authProvider"> }) {
  const { config, isLoading } = useAuthConfig();
  if (isLoading) return <SessionLoading />;
  return config[flag] ? <Outlet /> : <Navigate to="/login" replace />;
}

/** Ruta que exige un permiso (`users:read`); sin él, a la página 403. Va dentro de `RequireAuth`. */
export function RequirePermission({ permission }: { permission: string }) {
  const can = useCan();
  return can(permission) ? <Outlet /> : <Navigate to="/403" replace />;
}

/** Ruta que exige un rol; sin él, a la página 403. Va dentro de `RequireAuth`. */
export function RequireRole({ role }: { role: string }) {
  const hasRole = useHasRole();
  return hasRole(role) ? <Outlet /> : <Navigate to="/403" replace />;
}
