import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useServices, useSession } from "@/app/hooks";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LANGUAGES } from "@/i18n";
import { applyProfileLanguage } from "@/i18n/profile-language";
import { applyApiError } from "@/lib/api/form-errors";
import { updateProfile } from "@/features/auth/api";

interface Values {
  firstName: string;
  lastName: string;
  locale: string;
}

/** Nombre, apellido e idioma (`PATCH /auth/me`). El correo es de solo lectura. */
export function ProfileForm() {
  const { t } = useTranslation();
  const services = useServices();
  const user = useSession((state) => state.user);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const schema = useMemo(
    () =>
      z.object({
        firstName: z.string().trim().min(1, t("auth.validation.required")),
        lastName: z.string().trim().min(1, t("auth.validation.required")),
        locale: z.string().min(1),
      }),
    [t],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: user?.firstName ?? "",
      lastName: user?.lastName ?? "",
      locale: user?.locale ?? "es",
    },
  });
  const save = useMutation({ mutationFn: (values: Values) => updateProfile(services, values) });

  async function submit(values: Values) {
    setFailure(null);
    setDone(false);
    try {
      const { user: updated } = await save.mutateAsync(values);
      services.session.getState().setUser(updated);
      applyProfileLanguage(updated.locale);
      form.reset({
        firstName: updated.firstName,
        lastName: updated.lastName,
        locale: updated.locale,
      });
      setDone(true);
    } catch (error) {
      setFailure(applyApiError(form, error));
    }
  }

  if (!user) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("account.profile.form")}</CardTitle>
        <CardDescription>{user.email}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="firstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("account.profile.firstName")}</FormLabel>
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
                    <FormLabel>{t("account.profile.lastName")}</FormLabel>
                    <FormControl>
                      <Input autoComplete="family-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="locale"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("account.profile.language")}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full sm:w-64">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {LANGUAGES.map((language) => (
                        <SelectItem key={language} value={language}>
                          {t(`language.${language}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>{t("account.profile.emailReadonly")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {done ? (
              <p role="status" className="text-sm">
                {t("account.profile.saved")}
              </p>
            ) : null}
            {failure ? (
              <p role="alert" className="text-destructive text-sm">
                {failure}
              </p>
            ) : null}
            <Button type="submit" className="self-start" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? t("sheet.saving") : t("account.profile.save")}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
