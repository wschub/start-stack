"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Profile } from "../account-actions";
import { AccountPage, type FirebaseSettings } from "./account-page";
import { RegisterForm } from "./register-form";
import { VerifyEmail } from "./verify-email";

/** Lo que se recuerda entre pasos. La contraseña no: se va con el formulario. */
type Step =
  | { name: "form" }
  | { name: "verify"; email: string; profile: Profile; failure?: unknown }
  | { name: "done" };

export function RegisterPage({ firebase }: { firebase: FirebaseSettings }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ name: "form" });
  const done = () => setStep({ name: "done" });
  return (
    <AccountPage firebase={firebase}>
      {(config) =>
        step.name === "form" ? (
          <RegisterForm
            firebase={config}
            onRegistered={done}
            onUnverified={(pending) => setStep({ name: "verify", ...pending })}
          />
        ) : step.name === "verify" ? (
          <VerifyEmail firebase={config} {...step} onRegistered={done} />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>{t("account.register.title")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p role="status" className="text-sm">
                {t("account.notice.registered")}
              </p>
              <Button asChild>
                <Link prefetch={false} href="/login">
                  {t("account.register.signIn")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        )
      }
    </AccountPage>
  );
}
