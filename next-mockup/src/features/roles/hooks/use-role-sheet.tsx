import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import type { FieldFailure } from "@/components/data-table";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { apiErrorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import type { PermissionGroup } from "@/lib/api/types";
import { notify } from "@/lib/notify";
import { sameSet } from "@/lib/same-set";
import { useServerSheet } from "@/lib/use-server-sheet";
import { PermissionPicker } from "../components/permission-picker";
import { type RoleInput, type RoleRow, rolesApi } from "../roles-api";

interface Values {
  name: string;
  description: string;
  permissions: string[];
}

const EMPTY: Values = { name: "", description: "", permissions: [] };

/** Solo lo que cambió: así, quien edita el nombre no pisa los permisos que otra persona acaba de cambiar. */
function changesOf(row: RoleRow, input: RoleInput): Partial<RoleInput> {
  return {
    ...(input.name === row.name ? {} : { name: input.name }),
    ...(input.description === row.description ? {} : { description: input.description }),
    ...(sameSet(input.permissions, row.permissions) ? {} : { permissions: input.permissions }),
  };
}

/** El único panel de la página: crear y editar. `groups` es el catálogo; `undefined`, si no se pudo leer. */
export function useRoleSheet(groups: PermissionGroup[] | undefined, refresh: () => Promise<void>) {
  const { t } = useTranslation();
  /** Permisos que la API rechazó: se señalan en el selector. */
  const [unknown, setUnknown] = useState<string[]>([]);
  const schema = useMemo(
    () =>
      z.object({
        name: z
          .string()
          .trim()
          .min(1, t("auth.validation.required"))
          .max(200, t("roles.validation.name")),
        description: z.string().trim().max(1000, t("roles.validation.description")),
        permissions: z.array(z.string()),
      }),
    [t],
  );

  return useServerSheet<RoleRow, Values>(
    {
      name: t("roles.sheet.name"),
      schema,
      defaultValues: (row) =>
        row
          ? { name: row.name, description: row.description ?? "", permissions: row.permissions }
          : EMPTY,
      onSubmit: async (values, { row }) => {
        setUnknown([]);
        const input = { ...values, description: values.description || null };
        if (row) {
          const changes = changesOf(row, input);
          if (Object.keys(changes).length > 0) await rolesApi.update(row.publicId, changes);
        } else {
          await rolesApi.create(input);
        }
        // Antes de cerrar: el panel dice «Guardando…» hasta que la tabla ya enseña lo guardado.
        await refresh();
        notify.success(t(row ? "roles.toast.updated" : "roles.toast.created"));
      },
      describeError: (error): FieldFailure<Values>[] | null => {
        if (!(error instanceof ApiError)) return null;
        if (error.code === "ROLE_NAME_TAKEN") {
          return [{ field: "name", message: apiErrorText(error.code) }];
        }
        if (error.code === "UNKNOWN_PERMISSION") {
          setUnknown(error.errors.map(({ code }) => code));
          return [{ field: "permissions", message: apiErrorText(error.code) }];
        }
        return null;
      },
      fields: (form, { mode }) => (
        <>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("roles.sheet.nameLabel")}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("roles.sheet.description")}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="permissions"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("roles.sheet.permissions")}</FormLabel>
                {mode === "edit" ? (
                  <FormDescription>{t("roles.sheet.permissionsHint")}</FormDescription>
                ) : null}
                {groups ? (
                  <PermissionPicker
                    groups={groups}
                    value={field.value}
                    onChange={field.onChange}
                    unknown={unknown}
                  />
                ) : (
                  <p role="status" className="text-muted-foreground text-sm">
                    {t("permissionCatalog.failed")}
                  </p>
                )}
              </FormItem>
            )}
          />
        </>
      ),
    },
    refresh,
  );
}
