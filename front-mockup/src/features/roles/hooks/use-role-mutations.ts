import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useApi, useServices, useSession } from "@/app/hooks";
import { refreshSession } from "@/features/auth/session-actions";
import { usersKeys } from "@/features/users/queryKeys";
import { i18n } from "@/i18n";
import { errorText } from "@/lib/api/error-messages";
import type { Page } from "@/lib/api/list-params";
import type { Role } from "@/lib/api/types";
import { notify } from "@/lib/notify";
import { rolesApi, type RoleInput } from "../api";
import { rolesKeys } from "../queryKeys";

type Changes = Partial<Pick<Role, "name" | "description" | "permissions">>;
type ListSnapshot = [readonly unknown[], Page<Role> | undefined][];

/**
 * Cambiar o borrar un rol afecta a otras cachés: la columna de roles de la tabla de usuarios, los filtros de rol y
 * las opciones del Sheet de usuarios (`["roles", "options"]`, parte de `rolesKeys.all`). Todo se invalida, y
 * si el usuario conectado tiene ese rol se relee `/auth/me` (sus permisos pudieron cambiar).
 */
function useAfterRoleChange() {
  const queryClient = useQueryClient();
  const services = useServices();
  const ownRoles = useSession((state) => state.roles);
  return async (roleName?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: rolesKeys.all }),
      queryClient.invalidateQueries({ queryKey: usersKeys.all }),
    ]);
    if (roleName === undefined || ownRoles.includes(roleName)) await refreshSession(services);
  };
}

async function optimistic(
  queryClient: QueryClient,
  apply: (page: Page<Role>) => Page<Role>,
): Promise<ListSnapshot> {
  // Una lista en vuelo podría pisar el cambio optimista al terminar.
  await queryClient.cancelQueries({ queryKey: rolesKeys.lists });
  const snapshot = queryClient.getQueriesData<Page<Role>>({ queryKey: rolesKeys.lists });
  queryClient.setQueriesData<Page<Role>>({ queryKey: rolesKeys.lists }, (page) =>
    page ? apply(page) : page,
  );
  return snapshot;
}

function rollback(queryClient: QueryClient, snapshot: ListSnapshot | undefined): void {
  for (const [key, data] of snapshot ?? []) queryClient.setQueryData(key, data);
}

/** `POST /roles`. Sin optimismo (la fila no existe aún); refresca roles y usuarios. */
export function useCreateRole() {
  const api = useApi();
  const after = useAfterRoleChange();
  return useMutation({
    mutationFn: (input: RoleInput) => rolesApi.create(api, input).then((r) => r.role),
    onSuccess: () => notify.success(i18n.t("roles.toast.created")),
    onSettled: () => after(),
  });
}

/**
 * `PATCH /roles/:id`, optimista: la fila cambia al instante y vuelve atrás si falla. Al fallar solo avisa
 * con toast lo que no tiene un campo del formulario (el Sheet muestra los demás).
 */
export function useUpdateRole() {
  const api = useApi();
  const queryClient = useQueryClient();
  const after = useAfterRoleChange();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; roleName: string } & Changes) =>
      rolesApi.update(api, id, input).then((r) => r.role),
    onMutate: ({ id, roleName: _roleName, ...changes }) =>
      optimistic(queryClient, (page) => ({
        ...page,
        data: page.data.map((role) => (role.publicId === id ? { ...role, ...changes } : role)),
      })),
    onError: (_error, _variables, snapshot) => rollback(queryClient, snapshot),
    onSuccess: () => notify.success(i18n.t("roles.toast.updated")),
    // Si cambió el nombre, también el rol con el nombre anterior puede ser el del usuario.
    onSettled: (_role, _error, variables) => after(variables.roleName),
  });
}

/**
 * `DELETE /roles/:id`, optimista (la fila sale al instante; vuelve si falla). El backend se lo quita a todos
 * los usuarios que lo tienen: la tabla de usuarios se refresca.
 */
export function useDeleteRole() {
  const api = useApi();
  const queryClient = useQueryClient();
  const after = useAfterRoleChange();
  return useMutation({
    mutationFn: ({ id }: { id: string; roleName: string }) => rolesApi.remove(api, id),
    onMutate: ({ id }) =>
      optimistic(queryClient, (page) => ({
        ...page,
        data: page.data.filter((role) => role.publicId !== id),
        meta: { ...page.meta, total: Math.max(0, page.meta.total - 1) },
      })),
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      notify.error(errorText(error));
    },
    onSuccess: () => notify.success(i18n.t("roles.toast.deleted")),
    onSettled: (_data, _error, variables) => after(variables.roleName),
  });
}
