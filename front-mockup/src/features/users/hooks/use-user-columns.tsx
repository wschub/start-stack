import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createColumns, type SelectOption } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import type { UserListItem } from "@/lib/api/types";
import { USER_STATUSES, usersResource } from "../resource";
import { useRoles } from "./use-user-queries";

const col = createColumns<UserListItem>()(usersResource);

/** Las opciones del filtro de rol, cargadas de `GET /roles` (pageSize=100). */
function useRoleOptions(): { options: readonly SelectOption[]; isLoading: boolean } {
  const { roles, isLoading } = useRoles();
  return { options: roles.map((role) => ({ value: role.name, label: role.name })), isLoading };
}

/**
 * Las columnas de la tabla de usuarios, memoizadas. El filtro por rol solo existe si hay permiso para
 * leer los roles (sin él, `GET /roles` daría 403).
 */
export function useUserColumns() {
  const { t } = useTranslation();
  const { allowed: canReadRoles } = useRoles();

  return useMemo(
    () => [
      col.text("email", {
        label: t("users.columns.email"),
        sortable: true,
        filter: { type: "text" },
      }),
      col.custom("name", {
        label: t("users.columns.name"),
        sortBy: "firstName",
        render: (user) => `${user.firstName} ${user.lastName}`.trim(),
      }),
      col.badge("roles", {
        label: t("users.columns.roles"),
        ...(canReadRoles
          ? {
              filter: {
                type: "select" as const,
                field: "role" as const,
                label: t("users.filters.role"),
                options: useRoleOptions,
              },
            }
          : {}),
      }),
      col.badge("status", {
        label: t("users.columns.status"),
        sortable: true,
        style: {
          labels: { ACTIVE: t("users.status.ACTIVE"), INACTIVE: t("users.status.INACTIVE") },
          variants: { ACTIVE: "default", INACTIVE: "outline" },
        },
        filter: {
          type: "select",
          label: t("users.filters.status"),
          options: USER_STATUSES.map((status) => ({
            value: status,
            label: t(`users.status.${status}`),
          })),
        },
      }),
      // Solo jwt: el campo no existe con Firebase, así que la columna solo se ofrece si la API lo trae.
      col.custom("mustChangePassword", {
        label: t("users.columns.mustChangePassword"),
        defaultHidden: true,
        availableWhen: (rows) => rows.some((user) => user.mustChangePassword !== undefined),
        render: (user) =>
          user.mustChangePassword ? (
            <Badge variant="outline">{t("users.columns.mustChangePassword")}</Badge>
          ) : null,
      }),
      col.date("createdAt", {
        label: t("users.columns.createdAt"),
        sortable: true,
        filter: { type: "date-range", label: t("users.filters.createdAt") },
      }),
    ],
    [t, canReadRoles],
  );
}
