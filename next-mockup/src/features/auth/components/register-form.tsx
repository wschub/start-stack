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
import { Input } from "@/components/ui/input";
import { applyApiError } from "@/lib/api/form-errors";
import { type Profile, startRegistration } from "../account-actions";
import type { FirebaseWebConfig } from "../firebase-sign-in";

interface Values {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

interface Props {
  firebase: FirebaseWebConfig;
  onRegistered: () => void;
  /** La cuenta queda a la espera de verificar el correo. */
  onUnverified: (pending: { email: string; profile: Profile; failure?: unknown }) => void;
}

export function RegisterForm({ firebase, onRegistered, onUnverified }: Props) {
  const { t, i18n } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const schema = useMemo(() => {
    const name = z
      .string()
      .trim()
      .min(1, t("auth.validation.required"))
      .max(200, t("users.validation.name"));
    return z.object({
      firstName: name,
      lastName: name,
      email: z
        .string()
        .min(1, t("auth.validation.required"))
        .email(t("auth.validation.invalidEmail")),
      password: z
        .string()
        .min(1, t("auth.validation.required"))
        .min(12, t("account.password.length"))
        .max(128, t("account.password.length")),
    });
  }, [t]);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: "", lastName: "", email: "", password: "" },
  });

  async function submit({ email, password, firstName, lastName }: Values) {
    setFailure(null);
    const profile = { firstName, lastName, locale: i18n.resolvedLanguage ?? "en" };
    try {
      const result = await startRegistration(firebase, { email, password }, profile);
      if (result.status === "registered") onRegistered();
      else onUnverified({ email, profile, failure: result.failure });
    } catch (error) {
      setFailure(
        applyApiError(form, error, { EMAIL_ALREADY_EXISTS: "email", PASSWORD_POLICY: "password" }),
      );
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.register.title")}</CardTitle>
        <CardDescription>{t("account.register.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            method="post"
            onSubmit={form.handleSubmit(submit)}
            className="flex flex-col gap-4"
            noValidate
          >
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.register.firstName")}</FormLabel>
                  <FormControl>
                    <Input autoComplete="given-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.register.lastName")}</FormLabel>
                  <FormControl>
                    <Input autoComplete="family-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.register.email")}</FormLabel>
                  <FormControl>
                    <Input type="email" autoComplete="username" {...field} />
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
                  <FormLabel>{t("account.register.password")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormDescription>{t("account.password.policy")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {failure ? (
              <p role="alert" className="text-destructive text-sm">
                {failure}
              </p>
            ) : null}
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? t("common.loading") : t("account.register.submit")}
            </Button>
            <p className="text-muted-foreground text-center text-sm">
              {t("account.register.haveAccount")}{" "}
              <Link prefetch={false} href="/login" className="text-foreground underline">
                {t("account.register.signIn")}
              </Link>
            </p>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
