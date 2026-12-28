"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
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
import { errorText } from "@/lib/api/error-messages";
import { requestPasswordReset } from "../account-actions";
import type { FirebaseWebConfig } from "../firebase-sign-in";
import { AccountPage, type FirebaseSettings } from "./account-page";

export function ForgotPasswordPage({ firebase }: { firebase: FirebaseSettings }) {
  return (
    <AccountPage firebase={firebase}>{(config) => <ForgotForm firebase={config} />}</AccountPage>
  );
}

/** La respuesta es siempre la misma, exista o no la cuenta. */
export function ForgotForm({ firebase }: { firebase: FirebaseWebConfig }) {
  const { t, i18n } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const schema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .min(1, t("auth.validation.required"))
          .email(t("auth.validation.invalidEmail")),
      }),
    [t],
  );
  const form = useForm<{ email: string }>({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });

  async function submit({ email }: { email: string }) {
    setFailure(null);
    try {
      await requestPasswordReset(firebase, email, i18n.resolvedLanguage ?? "en");
      setSent(true);
    } catch (error) {
      setFailure(errorText(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.forgot.title")}</CardTitle>
        <CardDescription>{t("account.forgot.descriptionLink")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sent ? (
          <p role="status" className="text-sm">
            {t("account.forgot.sent")}
          </p>
        ) : (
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
                    <FormLabel>{t("account.forgot.email")}</FormLabel>
                    <FormControl>
                      <Input type="email" autoComplete="username" {...field} />
                    </FormControl>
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
                {form.formState.isSubmitting ? t("common.loading") : t("account.forgot.submit")}
              </Button>
            </form>
          </Form>
        )}
        <Link prefetch={false} href="/login" className="text-center text-sm underline">
          {t("account.forgot.back")}
        </Link>
      </CardContent>
    </Card>
  );
}
