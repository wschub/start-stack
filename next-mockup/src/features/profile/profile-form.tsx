"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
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
import { applyApiError } from "@/lib/api/form-errors";
import { mutate } from "@/lib/api/mutate";
import { useRefresh } from "@/lib/use-refresh";

interface Values {
  firstName: string;
  lastName: string;
  locale: string;
}

const FIELDS = ["firstName", "lastName", "locale"] as const;

/** Nombre, apellido e idioma. El correo es de solo lectura. Viaja solo lo que cambió. */
export function ProfileForm({ email, profile }: { email: string; profile: Values }) {
  const { t, i18n } = useTranslation();
  const refresh = useRefresh();
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const schema = useMemo(() => {
    const name = z
      .string()
      .trim()
      .min(1, t("auth.validation.required"))
      .max(200, t("users.validation.name"));
    return z.object({ firstName: name, lastName: name, locale: z.string().min(1) });
  }, [t]);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: profile });
  const { isDirty, isSubmitting } = form.formState;

  async function submit(values: Values) {
    setFailure(null);
    setDone(false);
    const changed = FIELDS.filter((field) => values[field] !== profile[field]);
    try {
      if (changed.length > 0) {
        await mutate("PATCH", "/api/auth/me", {
          body: Object.fromEntries(changed.map((field) => [field, values[field]])),
        });
      }
    } catch (error) {
      setFailure(applyApiError(form, error));
      return;
    }
    // Como al elegirlo en el menú: cambiar de idioma ya vuelve a pedir la página.
    if (changed.includes("locale") && i18n.resolvedLanguage !== values.locale) {
      await i18n.changeLanguage(values.locale);
    } else if (changed.length > 0) {
      await refresh();
    }
    form.reset(values);
    setDone(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("account.profile.form")}</CardTitle>
        <CardDescription>{email}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form
            method="post"
            onSubmit={form.handleSubmit(submit)}
            className="flex flex-col gap-4"
            noValidate
          >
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
            {done && !isDirty ? (
              <p role="status" className="text-sm">
                {t("account.profile.saved")}
              </p>
            ) : null}
            {failure ? (
              <p role="alert" className="text-destructive text-sm">
                {failure}
              </p>
            ) : null}
            <Button type="submit" className="self-start" disabled={!isDirty || isSubmitting}>
              {isSubmitting ? t("sheet.saving") : t("account.profile.save")}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
