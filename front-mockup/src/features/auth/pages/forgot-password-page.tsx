import { AuthShell } from "../components/auth-shell";
import { ForgotForm } from "../components/forgot-form";

export function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotForm />
    </AuthShell>
  );
}
