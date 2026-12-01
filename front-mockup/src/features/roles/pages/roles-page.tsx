import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCan } from "@/app/hooks";
import { DataTable, type RowActions } from "@/components/data-table";
import { PageHeader } from "@/components/layout/page-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/api/types";
import { useRoleColumns } from "../hooks/use-role-columns";
import { useDeleteRole } from "../hooks/use-role-mutations";
import { useRoleSheet } from "../hooks/use-role-sheet";
import { rolesKeys } from "../queryKeys";
import { rolesResource } from "../resource";

const getRowId = (role: Role) => role.publicId;

/** La tabla de roles: ver con `roles:read`; crear, editar y borrar con `roles:manage`. */
export function RolesPage() {
  const { t } = useTranslation();
  const can = useCan();
  const columns = useRoleColumns();
  const sheet = useRoleSheet();
  const remove = useDeleteRole();
  const [toDelete, setToDelete] = useState<Role | null>(null);

  const canManage = can("roles:manage");
  const { openEdit } = sheet;

  // Los roles de sistema no se editan ni se borran: la acción sale deshabilitada y dice por qué.
  const rowActions = useCallback<RowActions<Role>>(
    (role) => {
      const hint = role.isSystem ? t("roles.actions.systemHint") : undefined;
      return [
        {
          label: t("roles.actions.edit"),
          disabled: role.isSystem,
          hint,
          onSelect: () => openEdit(role),
        },
        {
          label: t("roles.actions.delete"),
          destructive: true,
          disabled: role.isSystem,
          hint,
          onSelect: () => setToDelete(role),
        },
      ];
    },
    [t, openEdit],
  );

  return (
    <>
      <PageHeader title={t("pages.roles.title")} description={t("pages.roles.description")} />
      <DataTable<Role>
        tableId="roles"
        resource={rolesResource}
        path="/roles"
        queryKey={rolesKeys.list}
        columns={columns}
        getRowId={getRowId}
        rowActions={canManage ? rowActions : undefined}
        toolbarExtra={
          canManage ? (
            <Button size="sm" onClick={sheet.openCreate}>
              {t("roles.actions.create")}
            </Button>
          ) : null
        }
      />
      {sheet.element}
      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("roles.delete.title", { name: toDelete?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && toDelete.userCount > 0
                ? t("roles.delete.withUsers", { count: toDelete.userCount })
                : t("roles.delete.noUsers")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sheet.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (toDelete) remove.mutate({ id: toDelete.publicId, roleName: toDelete.name });
                setToDelete(null);
              }}
            >
              {t("roles.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
