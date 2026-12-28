"use client";

import { useTranslation } from "react-i18next";
import { AccountPage, type FirebaseSettings } from "./account-page";
import { LoginForm } from "./login-form";

const NOTICES = {
  expired: "session.expired",
  inactive: "auth.errors.accountInactive",
  notRegistered: "auth.errors.notRegistered",
} as const;

interface Props {
  firebase: FirebaseSettings;
  /** Ya comprobado en el servidor: una ruta interna. */
  destination: string;
  registrationOpen: boolean;
  /** Por qué ya no vale la sesión que había. */
  notice?: keyof typeof NOTICES | undefined;
}

export function LoginPage({ firebase, destination, registrationOpen, notice }: Props) {
  const { t } = useTranslation();
  return (
    <AccountPage firebase={firebase}>
      {(config) => (
        <>
          {notice ? (
            <p role="status" className="bg-muted rounded-md border p-3 text-sm">
              {t(NOTICES[notice])}
            </p>
          ) : null}
          <LoginForm
            firebase={config}
            registrationOpen={registrationOpen}
            // Carga completa: la página siguiente empieza sin nada de la anterior.
            onSuccess={() => window.location.replace(destination)}
          />
        </>
      )}
    </AccountPage>
  );
}
