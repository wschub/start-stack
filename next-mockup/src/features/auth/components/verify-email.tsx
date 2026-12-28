"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { errorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import { finishRegistration, type Profile, resendVerification } from "../account-actions";
import type { FirebaseWebConfig } from "../firebase-sign-in";

interface Props {
  firebase: FirebaseWebConfig;
  email: string;
  profile: Profile;
  /** Por qué no salió el primer correo, si no salió. */
  failure?: unknown;
  onRegistered: () => void;
}

/**
 * El registro espera a que la persona abra el enlace del correo. Mientras tanto no se guarda ni la contraseña ni la sesión de
 * Firebase: cada botón vuelve a pedir la contraseña, y se borra al usarla.
 */
export function VerifyEmail({ firebase, email, profile, failure: initial, onRegistered }: Props) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<unknown>(initial);
  const [resent, setResent] = useState(false);
  const schema = useMemo(
    () => z.object({ password: z.string().min(1, t("auth.validation.required")) }),
    [t],
  );
  const form = useForm<{ password: string }>({
    resolver: zodResolver(schema),
    defaultValues: { password: "" },
  });
  const busy = form.formState.isSubmitting;

  const withPassword = (action: (credentials: { email: string; password: string }) => unknown) =>
    form.handleSubmit(async ({ password }) => {
      setFailure(undefined);
      setResent(false);
      try {
        await action({ email, password });
      } catch (error) {
        setFailure(error);
      } finally {
        form.reset();
      }
    });
  const confirm = withPassword(async (credentials) => {
    await finishRegistration(firebase, credentials, profile);
    onRegistered();
  });
  const resend = withPassword(async (credentials) => {
    await resendVerification(firebase, credentials, profile.locale);
    setResent(true);
  });

  const message =
    failure === undefined
      ? null
      : failure instanceof ApiError && failure.code === "INVALID_CREDENTIALS"
        ? t("auth.errors.invalidCredentials")
        : errorText(failure);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.verify.title")}</CardTitle>
        <CardDescription>{t("account.verify.description", { email })}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form method="post" onSubmit={confirm} className="flex flex-col gap-4" noValidate>
            {/* Para que el gestor de contraseñas sepa de qué cuenta es. */}
            <input type="hidden" name="email" autoComplete="username" value={email} readOnly />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.register.password")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="current-password" {...field} />
                  </FormControl>
                  <FormDescription>{t("verify.password")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {message ? (
              <p role="alert" className="text-destructive text-sm">
                {message}
              </p>
            ) : null}
            {resent ? (
              <p role="status" className="text-sm">
                {t("account.verify.resent")}
              </p>
            ) : null}
            <Button type="submit" disabled={busy}>
              {busy ? t("common.loading") : t("account.verify.confirm")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={(event) => void resend(event)}
            >
              {t("account.verify.resend")}
            </Button>
            <Link prefetch={false} href="/login" className="text-center text-sm underline">
              {t("account.forgot.back")}
            </Link>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
