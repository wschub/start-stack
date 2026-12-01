import { Navigate, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useSession } from "@/app/hooks";
import { LoginForm } from "../components/login-form";
import { AuthShell } from "../components/auth-shell";

interface LocationState {
  from?: { pathname: string; search?: string };
  /** Aviso de otra pantalla (cuenta creada, contraseña restablecida). */
  notice?: "registered" | "passwordReset";
}

export function LoginPage() {
  const { t } = useTranslation();
  const status = useSession((state) => state.status);
  const navigate = useNavigate();
  const state = useLocation().state as LocationState | null;
  const destination = state?.from ? `${state.from.pathname}${state.from.search ?? ""}` : "/";

  if (status === "authenticated") return <Navigate to={destination} replace />;

  return (
    <AuthShell>
      {state?.notice ? (
        <p role="status" className="bg-muted rounded-md border p-3 text-sm">
          {t(`account.notice.${state.notice}`)}
        </p>
      ) : null}
      <LoginForm onSuccess={() => void navigate(destination, { replace: true })} />
    </AuthShell>
  );
}
