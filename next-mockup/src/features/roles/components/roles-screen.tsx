"use client";

import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { DataTable, type RowActions, type TableParams } from "@/components/data-table";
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
import { errorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import type { Page } from "@/lib/api/list-params";
import type { PermissionGroup } from "@/lib/api/types";
import { notify } from "@/lib/notify";
import { useRefresh } from "@/lib/use-refresh";
import { useRoleColumns } from "../hooks/use-role-columns";
import { useRoleSheet } from "../hooks/use-role-sheet";
import { type RoleRow, rolesApi } from "../roles-api";

interface Props {
  /** Ocultar un botón no protege nada: la autorización es de la API. */
  canManage: boolean;
  page: Page<RoleRow>;
  params: TableParams;
  groups: PermissionGroup[] | undefined;
}

const getRowId = (role: RoleRow) => role.publicId;

export function RolesScreen({ canManage, page, params, groups }: Props) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const columns = useRoleColumns();
  const sheet = useRoleSheet(groups, refresh);
  const [toDelete, setToDelete] = useState<RoleRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(role: RoleRow) {
    setBusy(true);
    let unreachable = false;
    try {
      await rolesApi.remove(role.publicId);
      notify.success(t("roles.toast.deleted"));
    } catch (error) {
      notify.error(errorText(error));
      unreachable = error instanceof ApiError && error.code === "NETWORK_ERROR";
    }
    // Si no se llegó a la API, refrescar solo cambiaría la tabla por una página de error.
    if (!unreachable) await refresh();
    setBusy(false);
  }

  const { openEdit } = sheet;
  // Los roles de sistema no se tocan: la acción sale deshabilitada y dice por qué.
  const rowActions = useCallback<RowActions<RoleRow>>(
    (role) => {
      const hint = role.isSystem ? t("roles.actions.systemHint") : undefined;
      const disabled = busy || role.isSystem;
      return [
        { label: t("roles.actions.edit"), disabled, hint, onSelect: () => openEdit(role) },
        {
          label: t("roles.actions.delete"),
          destructive: true,
          disabled,
          hint,
          onSelect: () => setToDelete(role),
        },
      ];
    },
    [t, openEdit, busy],
  );

  return (
    <>
      <PageHeader title={t("pages.roles.title")} description={t("pages.roles.description")} />
      <DataTable<RoleRow>
        tableId="roles"
        columns={columns}
        rows={page.data}
        meta={page.meta}
        params={params}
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
            <AlertDialogAction onClick={() => toDelete && void remove(toDelete)}>
              {t("roles.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
