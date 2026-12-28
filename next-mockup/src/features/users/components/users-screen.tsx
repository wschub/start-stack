"use client";

import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type BulkActions,
  DataTable,
  type RowActions,
  type TableParams,
} from "@/components/data-table";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import type { Page } from "@/lib/api/list-params";
import { notify } from "@/lib/notify";
import { useRefresh } from "@/lib/use-refresh";
import type { RoleOption } from "@/server/lists";
import { changeStatusOf } from "../change-status";
import { useCreatedUser } from "../hooks/use-created-user";
import { useUserColumns } from "../hooks/use-user-columns";
import { useUserSheet } from "../hooks/use-user-sheet";
import type { UserStatus } from "../resource";
import type { UserRow } from "../users-api";
import { CreatedUserDialog } from "./created-user-dialog";

/** Quién mira y qué se le ofrece. Ocultar un botón no protege nada: la autorización es de la API. */
export interface Actor {
  publicId: string;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canAssignRoles: boolean;
}

interface Props {
  actor: Actor;
  page: Page<UserRow>;
  params: TableParams;
  roles: RoleOption[] | undefined;
}

const getRowId = (user: UserRow) => user.publicId;

export function UsersScreen({ actor, page, params, roles }: Props) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const columns = useUserColumns(roles);
  const [created, setCreated] = useCreatedUser();
  const [busy, setBusy] = useState(false);

  const isSelf = useCallback((user: UserRow) => user.publicId === actor.publicId, [actor.publicId]);
  const isLocked = useCallback(
    (user: UserRow) => isSelf(user) || (user.roles.includes("SUPER_ADMIN") && !actor.isSuperAdmin),
    [isSelf, actor.isSuperAdmin],
  );

  const sheet = useUserSheet({
    roles,
    canAssignRoles: actor.canAssignRoles && roles !== undefined,
    isSelf,
    isLocked,
    onCreated: setCreated,
    refresh,
  });

  const changeStatus = useCallback(
    async (ids: string[], status: UserStatus) => {
      setBusy(true);
      const { ok, errors } = await changeStatusOf(ids, status);
      const [first] = errors;
      if (ok === 0 && ids.length > 1) {
        notify.error(t("users.toast.bulkFailed", { failed: errors.length }));
      } else if (first !== undefined && ok > 0) {
        notify.warning(t("users.toast.bulkPartial", { ok, failed: errors.length }));
      } else if (first !== undefined) {
        notify.error(errorText(first));
      } else if (ids.length > 1) {
        notify.success(t("users.toast.bulkOk", { count: ok }));
      } else {
        notify.success(
          t(status === "ACTIVE" ? "users.toast.activated" : "users.toast.deactivated"),
        );
      }
      // Si no se llegó a la API, refrescar solo cambiaría la tabla por una página de error.
      const unreachable = errors.every(
        (error) => error instanceof ApiError && error.code === "NETWORK_ERROR",
      );
      if (ok > 0 || !unreachable) await refresh();
      setBusy(false);
    },
    [t, refresh],
  );

  const { openEdit } = sheet;
  const rowActions = useCallback<RowActions<UserRow>>(
    (user) => {
      const active = user.status === "ACTIVE";
      return [
        { label: t("users.actions.edit"), onSelect: () => openEdit(user) },
        {
          label: t(active ? "users.actions.deactivate" : "users.actions.activate"),
          disabled: busy || isLocked(user),
          onSelect: () => void changeStatus([user.publicId], active ? "INACTIVE" : "ACTIVE"),
        },
      ];
    },
    [t, openEdit, busy, isLocked, changeStatus],
  );

  const bulkActions = useCallback<BulkActions<UserRow>>(
    ({ rows, clear }) => {
      const run = (status: UserStatus) =>
        void changeStatus(rows.map(getRowId), status).finally(clear);
      const locked = rows.some(isLocked);
      return (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run("ACTIVE")}>
            {t("users.actions.bulkActivate")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || locked}
            title={locked ? t("users.actions.cannotBulk") : undefined}
            onClick={() => run("INACTIVE")}
          >
            {t("users.actions.bulkDeactivate")}
          </Button>
        </>
      );
    },
    [busy, isLocked, t, changeStatus],
  );

  return (
    <>
      <PageHeader title={t("pages.users.title")} description={t("pages.users.description")} />
      <DataTable<UserRow>
        tableId="users"
        columns={columns}
        rows={page.data}
        meta={page.meta}
        params={params}
        getRowId={getRowId}
        rowActions={actor.canUpdate ? rowActions : undefined}
        bulkActions={actor.canUpdate ? bulkActions : undefined}
        toolbarExtra={
          actor.canCreate ? (
            <Button size="sm" onClick={sheet.openCreate}>
              {t("users.actions.create")}
            </Button>
          ) : null
        }
      />
      {sheet.element}
      {created ? (
        <CreatedUserDialog
          created={created}
          onClose={() => {
            setCreated(null);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}
