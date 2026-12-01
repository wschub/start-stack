import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AuthShell } from "../components/auth-shell";
import { ResetForm } from "../components/reset-form";

/**
 * Lee el token de `?token=…` UNA vez y lo quita de la URL (`history.replaceState`) para que no quede
 * en el historial ni viaje en un `Referer`; el token vive solo en el estado del componente.
 */
function useTokenFromUrl(): string {
  const { search } = useLocation();
  const [token] = useState(() => new URLSearchParams(search).get("token") ?? "");
  useEffect(() => {
    if (!token) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token")) return;
    url.searchParams.delete("token");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [token]);
  return token;
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const token = useTokenFromUrl();
  return (
    <AuthShell>
      {token ? (
        <ResetForm mode="link" token={token} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("account.reset.title")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p role="alert">{t("account.reset.missingToken")}</p>
            <Link to="/forgot-password" className="underline">
              {t("account.reset.requestNew")}
            </Link>
          </CardContent>
        </Card>
      )}
    </AuthShell>
  );
}
