import { Navigate, Outlet, useLocation } from "react-router";
import { useCan, useHasRole, useSession } from "@/app/hooks";
import { Skeleton } from "@/components/ui/skeleton";

function SessionLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center p-6" aria-busy="true">
      <Skeleton className="h-24 w-full max-w-sm" />
    </div>
  );
}

/** Ruta que exige sesión: sin ella, al login (recordando a dónde iba). */
export function RequireAuth() {
  const status = useSession((state) => state.status);
  const location = useLocation();

  if (status === "loading") return <SessionLoading />;
  if (status === "anonymous") return <Navigate to="/login" state={{ from: location }} replace />;
  return <Outlet />;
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
