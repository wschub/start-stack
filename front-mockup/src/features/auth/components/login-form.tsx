import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Link } from "react-router";
import { useAuthConfig } from "@/app/auth-config";
import { useServices } from "@/app/hooks";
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
import { login } from "../session-actions";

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
export function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const { t } = useTranslation();
  const services = useServices();
  const { config } = useAuthConfig();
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
      await login(services, values);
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
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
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
            {config.passwordReset ? (
              <Link to="/forgot-password" className="text-center text-sm underline">
                {t("account.login.forgot")}
              </Link>
            ) : null}
            {config.publicRegistration ? (
              <p className="text-muted-foreground text-center text-sm">
                {t("account.login.noAccount")}{" "}
                <Link to="/register" className="text-foreground underline">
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
