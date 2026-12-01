import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useCan, useSession } from "@/app/hooks";
import { DataTable, type BulkActions, type RowActions } from "@/components/data-table";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import type { UserListItem } from "@/lib/api/types";
import { useBulkChangeStatus, useChangeUserStatus } from "../hooks/use-user-mutations";
import { useUserColumns } from "../hooks/use-user-columns";
import { useUserSheet } from "../hooks/use-user-sheet";
import { usersKeys } from "../queryKeys";
import { usersResource } from "../resource";

const getRowId = (user: UserListItem) => user.publicId;

/** La tabla de usuarios: filtros, orden, acciones por fila y masivas, y un solo Sheet para crear y editar. */
export function UsersPage() {
  const { t } = useTranslation();
  const can = useCan();
  const selfId = useSession((state) => state.user?.publicId);
  const actorRoles = useSession((state) => state.roles);
  const columns = useUserColumns();
  const sheet = useUserSheet();
  const changeStatus = useChangeUserStatus();
  const bulk = useBulkChangeStatus();

  const canUpdate = can("users:update");
  const canCreate = can("users:manage");
  const { openEdit } = sheet;
  const { mutate: setStatus } = changeStatus;

  // Lo evidente se deshabilita: no desactivarse a sí mismo ni tocar a un superadministrador sin serlo.
  // Lo demás (último superadministrador activo) lo decide la API y se explica con un aviso.
  const locked = useCallback(
    (user: UserListItem) =>
      user.publicId === selfId ||
      (user.roles.includes("SUPER_ADMIN") && !actorRoles.includes("SUPER_ADMIN")),
    [selfId, actorRoles],
  );

  const rowActions = useCallback<RowActions<UserListItem>>(
    (user) =>
      canUpdate
        ? [
            { label: t("users.actions.edit"), onSelect: () => openEdit(user) },
            user.status === "ACTIVE"
              ? {
                  label: t("users.actions.deactivate"),
                  disabled: locked(user),
                  onSelect: () => setStatus({ id: user.publicId, status: "INACTIVE" }),
                }
              : {
                  label: t("users.actions.activate"),
                  disabled: user.publicId !== selfId && locked(user),
                  onSelect: () => setStatus({ id: user.publicId, status: "ACTIVE" }),
                },
          ]
        : [],
    [canUpdate, t, openEdit, setStatus, locked, selfId],
  );

  const bulkActions = useCallback<BulkActions<UserListItem>>(
    ({ rows, clear }) => {
      const run = (status: "ACTIVE" | "INACTIVE") =>
        bulk.mutateAsync({ ids: rows.map(getRowId), status }).finally(clear);
      const cannotDeactivate = rows.some(locked);
      return (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={bulk.isPending}
            onClick={() => void run("ACTIVE")}
          >
            {t("users.actions.bulkActivate")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={bulk.isPending || cannotDeactivate}
            title={cannotDeactivate ? t("users.actions.cannotSelf") : undefined}
            onClick={() => void run("INACTIVE")}
          >
            {t("users.actions.bulkDeactivate")}
          </Button>
        </>
      );
    },
    [bulk, locked, t],
  );

  return (
    <>
      <PageHeader title={t("pages.users.title")} description={t("pages.users.description")} />
      <DataTable<UserListItem>
        tableId="users"
        resource={usersResource}
        path="/users"
        queryKey={usersKeys.list}
        columns={columns}
        getRowId={getRowId}
        rowActions={canUpdate ? rowActions : undefined}
        bulkActions={canUpdate ? bulkActions : undefined}
        toolbarExtra={
          canCreate ? (
            <Button size="sm" onClick={sheet.openCreate}>
              {t("users.actions.create")}
            </Button>
          ) : null
        }
      />
      {sheet.element}
    </>
  );
}
