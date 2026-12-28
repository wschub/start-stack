import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useAuth, useCan, useSession } from "@/app/hooks";
import { useResourceSheet, type FieldFailure, type ResourceMode } from "@/components/data-table";
import { Checkbox } from "@/components/ui/checkbox";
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
import { ApiError } from "@/lib/api/errors";
import { apiErrorText } from "@/lib/api/error-messages";
import type { UserListItem } from "@/lib/api/types";
import { CreatedUserDialog, type CreatedUser } from "../components/created-user-dialog";
import {
  useChangeUserStatus,
  useCreateUser,
  useSetUserRoles,
  useUpdateUser,
} from "./use-user-mutations";
import { useRoles } from "./use-user-queries";

export interface UserFormValues {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  roleIds: string[];
  /** Al editar: los nombres de los roles marcados (no dependen de que la lista de roles haya cargado). */
  roleNames: string[];
  active: boolean;
}

const EMPTY: UserFormValues = {
  email: "",
  firstName: "",
  lastName: "",
  password: "",
  roleIds: [],
  roleNames: [],
  active: true,
};

/** El único Sheet de la página de usuarios: crear (users:manage) y editar (users:update). */
export function useUserSheet() {
  const { t } = useTranslation();
  const { roles, allowed: canReadRoles, isLoading: rolesLoading, failed: rolesFailed } = useRoles();
  const can = useCan();
  // Si el administrador da la contraseña inicial, el usuario deberá cambiarla al entrar.
  const { adminSetsPassword } = useAuth().capabilities;
  const [created, setCreated] = useState<CreatedUser | null>(null);
  // Asignar roles pide los dos permisos: `roles:assign` para guardar y `roles:read` para listarlos.
  const canAssignRoles = canReadRoles && can("roles:assign");
  const self = useSession((state) => state.user);
  const actorRoles = useSession((state) => state.roles);
  const createUser = useCreateUser((user) => {
    if (!adminSetsPassword) setCreated(user);
  });
  const updateUser = useUpdateUser();
  const changeStatus = useChangeUserStatus();
  const setRoles = useSetUserRoles();

  const schema = useMemo(() => {
    const name = z
      .string()
      .trim()
      .min(1, t("auth.validation.required"))
      .max(200, t("users.validation.name"));
    const create = z.object({
      email: z
        .string()
        .trim()
        .min(1, t("auth.validation.required"))
        .email(t("auth.validation.invalidEmail")),
      firstName: name,
      lastName: name,
      password: adminSetsPassword
        ? z
            .string()
            .min(12, t("users.validation.password"))
            .max(128, t("users.validation.password"))
        : z.string(),
      roleIds: z.array(z.string()),
      roleNames: z.array(z.string()),
      active: z.boolean(),
    });
    // Al editar, el correo, la contraseña y los roles no se tocan.
    const edit = z.object({
      email: z.string(),
      firstName: name,
      lastName: name,
      password: z.string(),
      roleIds: z.array(z.string()),
      roleNames: z.array(z.string()),
      active: z.boolean(),
    });
    return (mode: ResourceMode): z.ZodType<UserFormValues, UserFormValues> =>
      mode === "create" ? create : edit;
  }, [t, adminSetsPassword]);

  const sheet = useResourceSheet<UserListItem, UserFormValues>({
    name: t("users.sheet.name"),
    schema,
    defaultValues: (row) =>
      row
        ? {
            ...EMPTY,
            email: row.email,
            firstName: row.firstName,
            lastName: row.lastName,
            roleNames: row.roles,
            active: row.status === "ACTIVE",
          }
        : EMPTY,

    onSubmit: async (values, { mode, row }) => {
      if (mode === "create") {
        await createUser.mutateAsync({
          email: values.email.trim(),
          ...(adminSetsPassword ? { password: values.password } : {}),
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          roleIds: values.roleIds,
        });
        return;
      }
      if (!row) return;
      const profileChanged =
        values.firstName.trim() !== row.firstName || values.lastName.trim() !== row.lastName;
      if (profileChanged) {
        await updateUser.mutateAsync({
          id: row.publicId,
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
        });
      }
      if (values.active !== (row.status === "ACTIVE")) {
        await changeStatus.mutateAsync({
          id: row.publicId,
          status: values.active ? "ACTIVE" : "INACTIVE",
        });
      }
      // Tercero y último: los roles, solo si cambió el conjunto. Sin la lista de roles (cargando, fallida o
      // demasiado larga) no se pueden traducir nombres a ids: guardar así reemplazaría los roles del usuario
      // por una lista incompleta, así que se bloquea con un aviso en vez de enviar nada.
      if (canAssignRoles) {
        const before = new Set(row.roles);
        const after = new Set(values.roleNames);
        const changed = before.size !== after.size || [...after].some((name) => !before.has(name));
        if (changed) {
          const roleIds = [...after].flatMap((name) => {
            const role = roles.find((candidate) => candidate.name === name);
            return role ? [role.publicId] : [];
          });
          if (rolesLoading || rolesFailed || roleIds.length !== after.size) {
            throw new ApiError(0, "ROLES_NOT_LOADED", "The role list is not available");
          }
          await setRoles.mutateAsync({ id: row.publicId, roleIds, roleNames: [...after] });
        }
      }
    },

    describeError: (error): FieldFailure<UserFormValues>[] | null =>
      // 409: el correo ya existe → se marca en el campo del correo, no como aviso general.
      error instanceof ApiError &&
      ["EMAIL_ALREADY_EXISTS", "IDENTITY_EMAIL_ALREADY_EXISTS"].includes(error.code)
        ? [{ field: "email", message: apiErrorText(error.code) }]
        : null,

    fields: (form, { mode, row }) => {
      const isSelf = row !== null && row.publicId === self?.publicId;
      const protectedAccount =
        row !== null && row.roles.includes("SUPER_ADMIN") && !actorRoles.includes("SUPER_ADMIN");
      const statusLocked = isSelf || protectedAccount;

      return (
        <>
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("users.sheet.email")}</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="off"
                    readOnly={mode === "edit"}
                    disabled={mode === "edit"}
                    {...field}
                  />
                </FormControl>
                {mode === "edit" ? (
                  <FormDescription>{t("users.sheet.emailReadonly")}</FormDescription>
                ) : null}
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("users.sheet.firstName")}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...field} />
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
                <FormLabel>{t("users.sheet.lastName")}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {mode === "create" && adminSetsPassword ? (
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("users.sheet.password")}</FormLabel>
                  <FormControl>
                    <Input type="password" autoComplete="new-password" {...field} />
                  </FormControl>
                  <FormDescription>{t("users.sheet.passwordHint")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          {mode === "create" && canReadRoles ? (
            <FormField
              control={form.control}
              name="roleIds"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("users.sheet.roles")}</FormLabel>
                  <div className="flex flex-col gap-2">
                    {roles.map((role) => (
                      <label key={role.publicId} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={field.value.includes(role.publicId)}
                          onCheckedChange={(checked) =>
                            field.onChange(
                              checked === true
                                ? [...field.value, role.publicId]
                                : field.value.filter((id) => id !== role.publicId),
                            )
                          }
                        />
                        {role.name}
                      </label>
                    ))}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          {mode === "create" ? (
            <p role="note" className="text-muted-foreground text-sm">
              {adminSetsPassword
                ? t("users.sheet.mustChangeNote")
                : t("users.sheet.ownPasswordNote")}
            </p>
          ) : null}
          {mode === "edit" && canAssignRoles ? (
            <FormField
              control={form.control}
              name="roleNames"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("users.sheet.roles")}</FormLabel>
                  <div className="flex flex-col gap-2">
                    {roles.map((role) => (
                      <label key={role.publicId} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={field.value.includes(role.name)}
                          onCheckedChange={(checked) =>
                            field.onChange(
                              checked === true
                                ? [...field.value, role.name]
                                : field.value.filter((name) => name !== role.name),
                            )
                          }
                        />
                        {role.name}
                      </label>
                    ))}
                  </div>
                  <FormDescription>{t("users.sheet.rolesHint")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          {mode === "edit" ? (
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
                        disabled={statusLocked}
                      />
                    </FormControl>
                  </div>
                  {statusLocked ? (
                    <FormDescription>
                      {isSelf ? t("users.sheet.activeSelf") : t("users.sheet.activeProtected")}
                    </FormDescription>
                  ) : null}
                </FormItem>
              )}
            />
          ) : null}
        </>
      );
    },
  });

  return {
    ...sheet,
    element: (
      <>
        {sheet.element}
        {created ? <CreatedUserDialog created={created} onClose={() => setCreated(null)} /> : null}
      </>
    ),
  };
}
