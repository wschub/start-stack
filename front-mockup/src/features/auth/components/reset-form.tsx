import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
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
import { applyApiError } from "@/lib/api/form-errors";
import { resetPassword } from "../api";
import { logout } from "../session-actions";

interface Values {
  email: string;
  code: string;
  password: string;
}

type Props =
  | { mode: "link"; token: string; defaultEmail?: undefined }
  | { mode: "code"; defaultEmail?: string; token?: undefined };

/**
 * Canjea el token del enlace o el código de 6 dígitos por una contraseña nueva. El reset revoca todas
 * las sesiones, así que éxito → login (con aviso), nunca sesión abierta.
 */
export function ResetForm(props: Props) {
  const { t } = useTranslation();
  const services = useServices();
  const navigate = useNavigate();
  const [failure, setFailure] = useState<string | null>(null);
  const byCode = props.mode === "code";
  const schema = useMemo(
    () =>
      z.object({
        email: byCode
          ? z
              .string()
              .min(1, t("auth.validation.required"))
              .email(t("auth.validation.invalidEmail"))
          : z.string(),
        code: byCode ? z.string().regex(/^\d{6}$/, t("account.reset.codeFormat")) : z.string(),
        password: z
          .string()
          .min(1, t("auth.validation.required"))
          .min(12, t("account.password.length"))
          .max(128, t("account.password.length")),
      }),
    [t, byCode],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: props.defaultEmail ?? "", code: "", password: "" },
  });

  async function submit(values: Values) {
    setFailure(null);
    try {
      await resetPassword(
        services,
        props.mode === "link"
          ? { token: props.token, password: values.password }
          : { email: values.email, code: values.code, password: values.password },
      );
      // El reset revoca todas las sesiones en el servidor: si esta pestaña tenía una abierta, se
      // descarta aquí también (si no, el login la daría por abierta y saltaría al panel).
      await logout(services);
      void navigate("/login", { replace: true, state: { notice: "passwordReset" } });
    } catch (error) {
      // INVALID_RESET_TOKEN / INVALID_RESET_CODE no son de un campo: salen como aviso general.
      setFailure(applyApiError(form, error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("account.reset.title")}</CardTitle>
        <CardDescription>
          {byCode ? t("account.reset.codeDescription") : t("account.reset.description")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
            {byCode ? (
              <>
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("account.reset.email")}</FormLabel>
                      <FormControl>
                        <Input type="email" autoComplete="username" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="code"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("account.reset.code")}</FormLabel>
                      <FormControl>
                        <Input
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            ) : null}
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.reset.password")}</FormLabel>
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
              {form.formState.isSubmitting ? t("common.loading") : t("account.reset.submit")}
            </Button>
            {!byCode && failure ? (
              <Link to="/forgot-password" className="text-center text-sm underline">
                {t("account.reset.requestNew")}
              </Link>
            ) : null}
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
