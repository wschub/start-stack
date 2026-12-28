import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useServices } from "@/app/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { errorText } from "@/lib/api/error-messages";

interface VerifyEmailProps {
  email: string;
  /** Por qué no salió el primer correo, si no salió. */
  initialFailure: string | null;
  /** Vuelve a intentar el registro; falla si el correo sigue sin verificar. */
  onVerified: () => Promise<void>;
}

/** El registro espera a que la persona abra el enlace del correo (solo con proveedores que lo exigen). */
export function VerifyEmail({ email, initialFailure, onVerified }: VerifyEmailProps) {
  const { t } = useTranslation();
  const { auth } = useServices();
  const [failure, setFailure] = useState(initialFailure);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setFailure(null);
    setResent(false);
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const resend = () =>
    run(async () => {
      await auth.requestEmailVerification();
      setResent(true);
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.verify.title")}</CardTitle>
        <CardDescription>{t("account.verify.description", { email })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {failure ? (
          <p role="alert" className="text-destructive text-sm">
            {failure}
          </p>
        ) : null}
        {resent ? (
          <p role="status" className="text-sm">
            {t("account.verify.resent")}
          </p>
        ) : null}
        <Button disabled={busy} onClick={() => void run(onVerified)}>
          {t("account.verify.confirm")}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void resend()}>
          {t("account.verify.resend")}
        </Button>
        <Link
          to="/login"
          className="text-center text-sm underline"
          // La cuenta existe en el proveedor, pero sin usuario en la API: no se deja esa sesión abierta.
          onClick={() => auth.endSession()}
        >
          {t("account.forgot.back")}
        </Link>
      </CardContent>
    </Card>
  );
}
