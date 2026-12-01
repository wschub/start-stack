import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createColumns } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import type { Role } from "@/lib/api/types";
import { rolesResource } from "../resource";

const col = createColumns<Role>()(rolesResource);

/** Las columnas de la tabla de roles, memoizadas: nombre, descripción, sistema, nº de usuarios y alta. */
export function useRoleColumns() {
  const { t } = useTranslation();
  return useMemo(
    () => [
      col.text("name", {
        label: t("roles.columns.name"),
        sortable: true,
        filter: { type: "text" },
      }),
      col.text("description", { label: t("roles.columns.description") }),
      {
        ...col.boolean("isSystem", {
          label: t("roles.columns.isSystem"),
          sortable: true,
          filter: { type: "boolean", label: t("roles.filters.isSystem") },
        }),
        cell: ({ getValue }: { getValue: () => unknown }) =>
          getValue() === true ? <Badge variant="secondary">{t("roles.system")}</Badge> : null,
      },
      col.number("userCount", { label: t("roles.columns.userCount") }),
      col.date("createdAt", { label: t("roles.columns.createdAt"), sortable: true }),
    ],
    [t],
  );
}
