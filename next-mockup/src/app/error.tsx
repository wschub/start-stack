"use client";

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** La página no se pudo pintar, casi siempre porque la API no contesta. La sesión no se toca. */
export default function ErrorPage() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t("session.unavailableTitle")}</h1>
      <p className="text-muted-foreground">{t("session.unavailable")}</p>
      <Button onClick={() => window.location.reload()}>{t("session.retry")}</Button>
    </main>
  );
}
