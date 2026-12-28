import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { z } from "zod";
import { useServices } from "@/app/hooks";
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
import { errorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import { applyApiError } from "@/lib/api/form-errors";
import { registerAccount } from "../api";
import { VerifyEmail } from "./verify-email";

interface Values {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

/** 201 → pasa al login con un aviso (no se abre sesión: puede que la cuenta aún no tenga permisos). */
export function RegisterForm({ onRegistered }: { onRegistered: () => void }) {
  const { t, i18n } = useTranslation();
  const services = useServices();
  const [failure, setFailure] = useState<string | null>(null);
  /** El registro quedó a la espera de verificar el correo. */
  const [verifying, setVerifying] = useState<{ failure: string | null } | null>(null);
  const schema = useMemo(
    () =>
      z.object({
        firstName: z.string().trim().min(1, t("auth.validation.required")),
        lastName: z.string().trim().min(1, t("auth.validation.required")),
        email: z
          .string()
          .min(1, t("auth.validation.required"))
          .email(t("auth.validation.invalidEmail")),
        password: z
          .string()
          .min(1, t("auth.validation.required"))
          .min(12, t("account.password.length"))
          .max(128, t("account.password.length")),
      }),
    [t],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: "", lastName: "", email: "", password: "" },
  });

  async function register(values: Values) {
    await registerAccount(services, { ...values, locale: i18n.resolvedLanguage });
    onRegistered();
  }

  async function submit(values: Values) {
    setFailure(null);
    try {
      await register(values);
    } catch (error) {
      if (error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED") {
        const sent = services.auth.requestEmailVerification();
        setVerifying({ failure: await sent.then(() => null, errorText) });
        return;
      }
      setFailure(
        applyApiError(form, error, { EMAIL_ALREADY_EXISTS: "email", PASSWORD_POLICY: "password" }),
      );
    }
  }

  if (verifying) {
    return (
      <VerifyEmail
        email={form.getValues("email")}
        initialFailure={verifying.failure}
        onVerified={() => register(form.getValues())}
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.register.title")}</CardTitle>
        <CardDescription>{t("account.register.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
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
              <Link to="/login" className="text-foreground underline">
                {t("account.register.signIn")}
              </Link>
            </p>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
