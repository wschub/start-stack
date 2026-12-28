"use client";

import { useTranslation } from "react-i18next";
import type { FirebaseWebConfig } from "../firebase-sign-in";
import { useForgetPrivatePages, useSessionSync } from "../session-sync";
import { AuthShell } from "./auth-shell";
import { LoginForm } from "./login-form";

const NOTICES = {
  expired: "session.expired",
  inactive: "auth.errors.accountInactive",
  notRegistered: "auth.errors.notRegistered",
} as const;

interface Props {
  firebase: FirebaseWebConfig | { missing: string[] };
  /** Ya comprobado en el servidor: una ruta interna. */
  destination: string;
  /** Por qué ya no vale la sesión que había. */
  notice?: keyof typeof NOTICES | undefined;
}

export function LoginPage({ firebase, destination, notice }: Props) {
  const { t } = useTranslation();
  useSessionSync();
  useForgetPrivatePages();
  if ("missing" in firebase) {
    return (
      <AuthShell>
        <div role="alert" className="grid gap-2 text-sm">
          <p className="font-medium">{t("setup.title")}</p>
          <p>{t("setup.description")}</p>
          <ul className="font-mono">
            {firebase.missing.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      {notice ? (
        <p role="status" className="bg-muted rounded-md border p-3 text-sm">
          {t(NOTICES[notice])}
        </p>
      ) : null}
      <LoginForm
        firebase={firebase}
        // Carga completa: la página siguiente empieza sin nada de la anterior.
        onSuccess={() => window.location.replace(destination)}
      />
    </AuthShell>
  );
}
