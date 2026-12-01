import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useResourceSheet, type FieldFailure } from "@/components/data-table";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/errors";
import { apiErrorText } from "@/lib/api/error-messages";
import type { Role } from "@/lib/api/types";
import { notify } from "@/lib/notify";
import { PermissionPicker } from "../components/permission-picker";
import { useCreateRole, useUpdateRole } from "./use-role-mutations";
import { usePermissions } from "./use-permissions";

export interface RoleFormValues {
  name: string;
  description: string;
  permissions: string[];
}

const EMPTY: RoleFormValues = { name: "", description: "", permissions: [] };

/** El único Sheet de la página de roles: crear y editar (`roles:manage`). */
export function useRoleSheet() {
  const { t } = useTranslation();
  const { groups, isLoading } = usePermissions();
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  // Claves que la API rechazó (`UNKNOWN_PERMISSION`): se señalan en el selector, no en un campo de texto.
  const [unknown, setUnknown] = useState<string[]>([]);

  const schema = useMemo(
    () =>
      z.object({
        name: z
          .string()
          .trim()
          .min(1, t("auth.validation.required"))
          .max(200, t("roles.validation.name")),
        description: z.string().max(1000, t("roles.validation.description")),
        permissions: z.array(z.string()),
      }),
    [t],
  );

  return useResourceSheet<Role, RoleFormValues>({
    name: t("roles.sheet.name"),
    schema,
    defaultValues: (row) =>
      row
        ? { name: row.name, description: row.description ?? "", permissions: row.permissions }
        : EMPTY,

    onSubmit: async (values, { mode, row }) => {
      setUnknown([]);
      const input = {
        name: values.name.trim(),
        description: values.description.trim() === "" ? null : values.description.trim(),
        permissions: values.permissions,
      };
      if (mode === "create") {
        await createRole.mutateAsync(input);
        return;
      }
      if (row) await updateRole.mutateAsync({ id: row.publicId, roleName: row.name, ...input });
    },

    describeError: (error): FieldFailure<RoleFormValues>[] | null => {
      if (!(error instanceof ApiError)) return null;
      if (error.code === "ROLE_NAME_TAKEN")
        return [{ field: "name", message: apiErrorText(error.code) }];
      const rejected = error.errors.filter((item) => item.field === "permissions");
      if (error.code === "UNKNOWN_PERMISSION" || rejected.length > 0) {
        setUnknown(rejected.map((item) => item.code));
        // Se avisa en el selector; el campo `permissions` no tiene un mensaje de formulario propio.
        return [{ field: "permissions", message: apiErrorText("UNKNOWN_PERMISSION") }];
      }
      if (error.code === "SYSTEM_ROLE_IMMUTABLE") {
        notify.error(apiErrorText(error.code));
        return [];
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
              <PermissionPicker
                groups={groups}
                value={field.value}
                onChange={field.onChange}
                loading={isLoading}
                unknown={unknown}
              />
            </FormItem>
          )}
        />
      </>
    ),
  });
}
