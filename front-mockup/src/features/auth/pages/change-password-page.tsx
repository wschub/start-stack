import { Navigate, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useServices, useSession } from "@/app/hooks";
import { Button } from "@/components/ui/button";
import { ChangePasswordForm } from "@/features/profile/components/change-password-form";
import { AuthShell } from "../components/auth-shell";
import { logout } from "../session-actions";

/**
 * Cambio obligatorio de contraseña (`mustChangePassword`): el administrador dio una contraseña inicial y
 * hasta cambiarla la API solo deja usar `/auth/me`, el cambio y cerrar sesión. Pantalla sin menú lateral.
 */
export function ChangePasswordPage() {
  const { t } = useTranslation();
  const services = useServices();
  const navigate = useNavigate();
  const mustChange = useSession((state) => state.user?.mustChangePassword === true);

  // Sin la marca no hay nada que forzar (p. ej. Firebase): al panel.
  if (!mustChange) return <Navigate to="/" replace />;

  return (
    <AuthShell>
      <div role="note" className="bg-muted rounded-md border p-3 text-sm">
        <p className="font-medium">{t("account.forced.title")}</p>
        <p className="text-muted-foreground mt-1">{t("account.forced.description")}</p>
      </div>
      <ChangePasswordForm onChanged={() => void navigate("/", { replace: true })} />
      <Button
        variant="outline"
        onClick={() => {
          void logout(services).then(() => navigate("/login", { replace: true }));
        }}
      >
        {t("account.forced.logout")}
      </Button>
    </AuthShell>
  );
}
