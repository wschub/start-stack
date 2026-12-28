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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/errors";
import { type FirebaseWebConfig, withFirebaseSignIn } from "../firebase-sign-in";
import { openSession } from "../session-api";

interface Values {
  email: string;
  password: string;
}

/** Código de la API → clave de traducción del mensaje que ve la persona. */
function messageKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INVALID_CREDENTIALS") return "auth.errors.invalidCredentials";
    if (error.code === "ACCOUNT_INACTIVE") return "auth.errors.accountInactive";
    if (error.code === "USER_NOT_REGISTERED") return "auth.errors.notRegistered";
    if (error.status === 429) return "auth.errors.tooManyAttempts";
    if (error.code === "NETWORK_ERROR") return "auth.errors.network";
  }
  return "auth.errors.unknown";
}

/** Formulario de acceso con la maquetación del bloque `login-01` de shadcn/ui. */
export function LoginForm({
  firebase,
  registrationOpen = false,
  onSuccess,
}: {
  firebase: FirebaseWebConfig;
  registrationOpen?: boolean;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  // El esquema se crea con los textos del idioma actual: así los mensajes salen ya traducidos.
  const schema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .min(1, t("auth.validation.required"))
          .email(t("auth.validation.invalidEmail")),
        password: z.string().min(1, t("auth.validation.required")),
      }),
    [t],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  async function submit(values: Values) {
    setFailure(null);
    try {
      await withFirebaseSignIn(firebase, values, openSession);
      onSuccess();
    } catch (error) {
      setFailure(messageKey(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("auth.login.title")}</CardTitle>
        <CardDescription>{t("auth.login.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {/* `method="post"`: si se envía antes de que arranque React, la contraseña no acaba en la dirección. */}
        <Form {...form}>
          <form
            method="post"
            onSubmit={form.handleSubmit(submit)}
            className="flex flex-col gap-4"
            noValidate
          >
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("auth.login.email")}</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      autoComplete="username"
                      placeholder="m@example.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("auth.login.password")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="current-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {failure ? (
              <p role="alert" className="text-destructive text-sm">
                {t(failure as "auth.errors.unknown")}
              </p>
            ) : null}
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? t("common.loading") : t("auth.login.submit")}
            </Button>
            <Link
              prefetch={false}
              href="/forgot-password"
              className="text-center text-sm underline"
            >
              {t("account.login.forgot")}
            </Link>
            {registrationOpen ? (
              <p className="text-muted-foreground text-center text-sm">
                {t("account.login.noAccount")}{" "}
                <Link prefetch={false} href="/register" className="text-foreground underline">
                  {t("account.login.register")}
                </Link>
              </p>
            ) : null}
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
