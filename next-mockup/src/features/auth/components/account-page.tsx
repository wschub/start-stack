"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { FirebaseWebConfig } from "../firebase-sign-in";
import { useForgetPrivatePages, useSessionSync } from "../session-sync";
import { AuthShell } from "./auth-shell";

export type FirebaseSettings = FirebaseWebConfig | { missing: string[] };

interface Props {
  firebase: FirebaseSettings;
  children: (firebase: FirebaseWebConfig) => ReactNode;
}

/** El marco de las páginas sin sesión: entrar, registrarse y recuperar la contraseña. Todas necesitan Firebase. */
export function AccountPage({ firebase, children }: Props) {
  const { t } = useTranslation();
  useSessionSync();
  useForgetPrivatePages();
  if (!("missing" in firebase)) return <AuthShell>{children(firebase)}</AuthShell>;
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
