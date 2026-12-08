import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { z } from "zod";
import { useAuth, useServices } from "@/app/hooks";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { applyApiError } from "@/lib/api/form-errors";
import { requestPasswordReset, type ResetMethod } from "../api";
import { ResetForm } from "./reset-form";

interface Values {
  email: string;
  method: ResetMethod;
}

/**
 * Pide las instrucciones. La respuesta es SIEMPRE la misma (exista o no la cuenta): no se enumeran
 * usuarios. Con el método «código» se muestra enseguida el formulario para canjearlo.
 */
export function ForgotForm() {
  const { t } = useTranslation();
  const services = useServices();
  const { resetByCode } = useAuth().capabilities;
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState<ResetMethod | null>(null);
  const [showReset, setShowReset] = useState(false);
  const schema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .min(1, t("auth.validation.required"))
          .email(t("auth.validation.invalidEmail")),
        method: z.enum(["link", "code"]),
      }),
    [t],
  );
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", method: "link" },
  });

  async function submit(values: Values) {
    setFailure(null);
    try {
      await requestPasswordReset(services, values);
      setSent(values.method);
    } catch (error) {
      setFailure(applyApiError(form, error));
    }
  }

  const codeFormVisible = showReset || sent === "code";

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("account.forgot.title")}</CardTitle>
          <CardDescription>
            {resetByCode ? t("account.forgot.description") : t("account.forgot.descriptionLink")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sent ? (
            <p role="status" className="text-sm">
              {sent === "code" ? t("account.forgot.sentCode") : t("account.forgot.sent")}
            </p>
          ) : (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4" noValidate>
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
                {resetByCode ? (
                  <FormField
                    control={form.control}
                    name="method"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("account.forgot.method")}</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="link">{t("account.forgot.link")}</SelectItem>
                            <SelectItem value="code">{t("account.forgot.code")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : null}
                {failure ? (
                  <p role="alert" className="text-destructive text-sm">
                    {failure}
                  </p>
                ) : null}
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? t("common.loading") : t("account.forgot.submit")}
                </Button>
                {resetByCode && !showReset ? (
                  <Button type="button" variant="link" onClick={() => setShowReset(true)}>
                    {t("account.forgot.haveCode")}
                  </Button>
                ) : null}
              </form>
            </Form>
          )}
          <p className="mt-4 text-center text-sm">
            <Link to="/login" className="underline">
              {t("account.forgot.back")}
            </Link>
          </p>
        </CardContent>
      </Card>
      {codeFormVisible ? <ResetForm mode="code" defaultEmail={form.getValues("email")} /> : null}
    </div>
  );
}
