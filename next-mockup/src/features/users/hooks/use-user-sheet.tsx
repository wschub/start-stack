import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { type FieldFailure, type ResourceMode, useResourceSheet } from "@/components/data-table";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiErrorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import { notify } from "@/lib/notify";
import type { RoleOption } from "@/server/lists";
import { RoleCheckboxes } from "../components/role-checkboxes";
import { usersApi, type UserRow } from "../users-api";

interface Values {
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  active: boolean;
}

const EMPTY: Values = { email: "", firstName: "", lastName: "", roles: [], active: true };

interface Options {
  /** `undefined`: no se pueden leer, o la lista falló. */
  roles: readonly RoleOption[] | undefined;
  canAssignRoles: boolean;
  isSelf: (user: UserRow) => boolean;
  /** Su estado no se puede cambiar desde aquí. */
  isLocked: (user: UserRow) => boolean;
  onCreated: (created: { email: string; passwordResetLink?: string }) => void;
  refresh: () => Promise<void>;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

/** El único panel de la página: crear y editar. La API decide; aquí solo se evita lo evidente. */
export function useUserSheet(options: Options) {
  const { t } = useTranslation();
  const { roles, canAssignRoles, isSelf, isLocked, refresh } = options;
  /** Un guardado que falló puede haber cambiado algo: un paso de varios, o una respuesta que no llegó. */
  const unsure = useRef(false);
  const schema = useMemo(() => {
    const name = z
      .string()
      .trim()
      .min(1, t("auth.validation.required"))
      .max(200, t("users.validation.name"));
    const fields = { firstName: name, lastName: name, roles: z.array(z.string()) };
    const edit = z.object({ ...fields, email: z.string(), active: z.boolean() });
    const create = edit.extend({
      email: z
        .string()
        .trim()
        .min(1, t("auth.validation.required"))
        .email(t("auth.validation.invalidEmail")),
    });
    return (mode: ResourceMode): z.ZodType<Values, Values> => (mode === "create" ? create : edit);
  }, [t]);

  /** Los identificadores de esos roles. Con una lista incompleta se quitarían roles sin querer: mejor no guardar. */
  function idsOf(names: readonly string[]): string[] {
    const ids = names.flatMap(
      (name) => roles?.find((candidate) => candidate.name === name)?.publicId ?? [],
    );
    if (ids.length !== names.length) {
      throw new ApiError(0, "ROLES_NOT_LOADED", "The role list is not available");
    }
    return ids;
  }

  async function update(row: UserRow, { firstName, lastName, active, roles: names }: Values) {
    // Antes de guardar nada: si no se pueden traducir, que no quede a medias.
    const roleIds = canAssignRoles && !sameSet(names, row.roles) ? idsOf(names) : undefined;
    if (firstName !== row.firstName || lastName !== row.lastName) {
      await usersApi.update(row.publicId, { firstName, lastName });
    }
    if (active !== (row.status === "ACTIVE")) {
      await usersApi.setStatus(row.publicId, active ? "ACTIVE" : "INACTIVE");
    }
    if (roleIds) await usersApi.setRoles(row.publicId, roleIds);
    // Antes de cerrar: el panel dice «Guardando…» hasta que la tabla ya enseña lo guardado.
    await options.refresh();
    notify.success(t("users.toast.updated"));
  }

  const sheet = useResourceSheet<UserRow, Values>({
    name: t("users.sheet.name"),
    schema,
    defaultValues: (row) =>
      row
        ? {
            email: row.email,
            firstName: row.firstName,
            lastName: row.lastName,
            roles: row.roles,
            active: row.status === "ACTIVE",
          }
        : EMPTY,
    onSubmit: async (values, { row }) => {
      unsure.current = true;
      if (row) {
        await update(row, values);
        unsure.current = false;
        return;
      }
      const { email, firstName, lastName } = values;
      const passwordResetLink = await usersApi.create({
        email,
        firstName,
        lastName,
        roleIds: idsOf(values.roles),
      });
      unsure.current = false;
      // La tabla se refresca al cerrar el diálogo: si refrescar fallase ahora, se perdería el enlace.
      options.onCreated({ email, passwordResetLink });
    },
    describeError: (error): FieldFailure<Values>[] | null =>
      error instanceof ApiError &&
      ["EMAIL_ALREADY_EXISTS", "IDENTITY_EMAIL_ALREADY_EXISTS"].includes(error.code)
        ? [{ field: "email", message: apiErrorText(error.code) }]
        : null,
    fields: (form, { row }) => (
      <>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("users.sheet.email")}</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="off" disabled={row !== null} {...field} />
              </FormControl>
              {row ? <FormDescription>{t("users.sheet.emailReadonly")}</FormDescription> : null}
              <FormMessage />
            </FormItem>
          )}
        />
        {(["firstName", "lastName"] as const).map((name) => (
          <FormField
            key={name}
            control={form.control}
            name={name}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t(`users.sheet.${name}`)}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
        {roles && (row === null || canAssignRoles) ? (
          <FormField
            control={form.control}
            name="roles"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("users.sheet.roles")}</FormLabel>
                <RoleCheckboxes roles={roles} value={field.value} onChange={field.onChange} />
                {row ? <FormDescription>{t("users.sheet.rolesHint")}</FormDescription> : null}
                <FormMessage />
              </FormItem>
            )}
          />
        ) : null}
        {row === null ? (
          <p role="note" className="text-muted-foreground text-sm">
            {t("users.sheet.ownPasswordNote")}
          </p>
        ) : (
          <FormField
            control={form.control}
            name="active"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between gap-4">
                  <FormLabel>{t("users.sheet.active")}</FormLabel>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={isLocked(row)}
                    />
                  </FormControl>
                </div>
                {isLocked(row) ? (
                  <FormDescription>
                    {t(isSelf(row) ? "users.sheet.activeSelf" : "users.sheet.activeProtected")}
                  </FormDescription>
                ) : null}
              </FormItem>
            )}
          />
        )}
      </>
    ),
  });

  // Al cerrar el panel, y no antes, para no perder lo escrito.
  useEffect(() => {
    if (sheet.isOpen || !unsure.current) return;
    unsure.current = false;
    void refresh();
  }, [sheet.isOpen, refresh]);

  return sheet;
}
