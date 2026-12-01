import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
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
import { changePassword } from "@/features/auth/api";
import { applyApiError } from "@/lib/api/form-errors";

interface Values {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** Cambio de contraseña (solo si `/auth/config` dice `passwordChange`). Las demás sesiones se cierran. */
export function ChangePasswordForm({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const services = useServices();
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const schema = useMemo(
    () =>
      z
        .object({
          currentPassword: z.string().min(1, t("auth.validation.required")),
          newPassword: z
            .string()
            .min(1, t("auth.validation.required"))
            .min(12, t("account.password.length"))
            .max(128, t("account.password.length")),
          confirmPassword: z.string().min(1, t("auth.validation.required")),
        })
        .refine((v) => v.newPassword === v.confirmPassword, {
          path: ["confirmPassword"],
          message: t("account.password.mismatch"),
        }),
    [t],
  );
  const empty: Values = { currentPassword: "", newPassword: "", confirmPassword: "" };
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: empty });

  async function submit(values: Values) {
    setFailure(null);
    setDone(false);
    try {
      await changePassword(services, {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      form.reset(empty);
      // La marca de cambio obligatorio, si la había, ya no vale: el store lo sabe sin releer /auth/me.
      const user = services.session.getState().user;
      if (user?.mustChangePassword)
        services.session.getState().setUser({ ...user, mustChangePassword: false });
      setDone(true);
      onChanged?.();
    } catch (error) {
      setFailure(applyApiError(form, error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("account.changePassword.title")}</CardTitle>
        <CardDescription>{t("account.changePassword.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
            <FormField
              control={form.control}
              name="currentPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.changePassword.current")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="current-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="newPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.changePassword.new")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormDescription>{t("account.password.policy")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="confirmPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.password.confirm")}</FormLabel>
                  <FormControl>
                    <PasswordInput autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {done ? (
              <p role="status" className="text-sm">
                {t("account.changePassword.changed")}
              </p>
            ) : null}
            {failure ? (
              <p role="alert" className="text-destructive text-sm">
                {failure}
              </p>
            ) : null}
            <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? t("sheet.saving") : t("account.changePassword.submit")}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
