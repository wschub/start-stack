import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createColumns } from "@/components/data-table";
import type { RoleOption } from "@/server/lists";
import { USER_STATUSES, usersResource } from "../resource";
import type { UserRow } from "../users-api";

const col = createColumns<UserRow>()(usersResource);

/** Las columnas de la tabla de usuarios. El filtro por rol solo existe si se pudieron leer los roles. */
export function useUserColumns(roles: readonly RoleOption[] | undefined) {
  const { t } = useTranslation();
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
        ...(roles
          ? {
              filter: {
                type: "select" as const,
                field: "role" as const,
                label: t("users.filters.role"),
                options: roles.map(({ name }) => ({ value: name, label: name })),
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
      col.date("createdAt", {
        label: t("users.columns.createdAt"),
        sortable: true,
        filter: { type: "date-range", label: t("users.filters.createdAt") },
      }),
    ],
    [t, roles],
  );
}
