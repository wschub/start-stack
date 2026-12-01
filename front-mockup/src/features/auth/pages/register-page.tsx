import { Navigate, useNavigate } from "react-router";
import { useSession } from "@/app/hooks";
import { AuthShell } from "../components/auth-shell";
import { RegisterForm } from "../components/register-form";

export function RegisterPage() {
  const status = useSession((state) => state.status);
  const navigate = useNavigate();
  if (status === "authenticated") return <Navigate to="/" replace />;
  return (
    <AuthShell>
      <RegisterForm
        onRegistered={() =>
          void navigate("/login", { replace: true, state: { notice: "registered" } })
        }
      />
    </AuthShell>
  );
}
