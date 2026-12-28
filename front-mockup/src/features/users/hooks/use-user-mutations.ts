import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useApi, useServices, useSession } from "@/app/hooks";
import { refreshSession } from "@/features/auth/session-actions";
import { rolesApi } from "@/features/roles/api";
import { rolesKeys } from "@/features/roles/queryKeys";
import type { Page } from "@/lib/api/list-params";
import type { User, UserListItem } from "@/lib/api/types";
import { errorText } from "@/lib/api/error-messages";
import { notify } from "@/lib/notify";
import { i18n } from "@/i18n";
import { usersApi, type CreateUserInput, type UpdateUserInput } from "../api";
import { usersKeys } from "../queryKeys";
import type { CreatedUser } from "../components/created-user-dialog";
import type { UserStatus } from "../resource";

type Changes = Partial<Pick<UserListItem, "firstName" | "lastName" | "status" | "roles">>;
type ListSnapshot = [readonly unknown[], Page<UserListItem> | undefined][];

interface Snapshot {
  lists: ListSnapshot;
  detail: [readonly unknown[], { id: string; data: User | undefined }][];
}

/**
 * Actualización optimista de usuarios (en todas las listas cacheadas y en los detalles) con vuelta
 * atrás. Es la pieza que mantiene la tabla y el Sheet sincronizados sin recargar ni copiar datos a
 * un `useState`: ambos leen la misma caché de TanStack Query.
 */
async function applyOptimistic(
  queryClient: QueryClient,
  changes: Map<string, Changes>,
): Promise<Snapshot> {
  // Una petición de lista en vuelo podría pisar el cambio optimista al terminar.
  await queryClient.cancelQueries({ queryKey: usersKeys.all });

  const lists = queryClient.getQueriesData<Page<UserListItem>>({ queryKey: usersKeys.lists });
  const detail = [...changes.keys()].map(
    (id) =>
      [
        usersKeys.detail(id),
        { id, data: queryClient.getQueryData<User>(usersKeys.detail(id)) },
      ] as const,
  );

  queryClient.setQueriesData<Page<UserListItem>>({ queryKey: usersKeys.lists }, (page) =>
    page
      ? {
          ...page,
          data: page.data.map((user) => {
            const change = changes.get(user.publicId);
            return change ? { ...user, ...change } : user;
          }),
        }
      : page,
  );
  for (const [id, change] of changes) {
    queryClient.setQueryData<User>(usersKeys.detail(id), (user) =>
      user ? { ...user, ...change } : user,
    );
  }
  return { lists, detail: detail.map(([key, value]) => [key, value]) };
}

function rollback(queryClient: QueryClient, snapshot: Snapshot | undefined): void {
  if (!snapshot) return;
  for (const [key, data] of snapshot.lists) queryClient.setQueryData(key, data);
  for (const [key, { data }] of snapshot.detail) queryClient.setQueryData(key, data);
}

/** `PATCH /users/:id` (nombre y apellido), optimista. Si falla vuelve atrás y avisa; el Sheet además lo muestra. */
export function useUpdateUser() {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & UpdateUserInput) =>
      usersApi.update(api, id, input).then((response) => response.user),
    onMutate: ({ id, ...input }) => applyOptimistic(queryClient, new Map([[id, input]])),
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      notify.error(errorText(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: usersKeys.all }),
  });
}

/**
 * `PUT /users/:id/roles` (reemplaza todos), optimista sobre la columna de roles de la tabla. Si falla vuelve
 * atrás y avisa. Al terminar refresca usuarios y roles (el `userCount` de cada rol cambió) y, si la persona
 * editada es la conectada, relee `/auth/me`: sus permisos pudieron cambiar y guards y menú deben reaccionar.
 */
export function useSetUserRoles() {
  const api = useApi();
  const queryClient = useQueryClient();
  const services = useServices();
  const selfId = useSession((state) => state.user?.publicId);

  return useMutation({
    mutationFn: ({ id, roleIds }: { id: string; roleIds: string[]; roleNames: string[] }) =>
      rolesApi.setUserRoles(api, id, roleIds),
    onMutate: ({ id, roleNames }) =>
      applyOptimistic(queryClient, new Map([[id, { roles: roleNames }]])),
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      notify.error(errorText(error));
    },
    onSettled: async (_data, _error, { id }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: usersKeys.all }),
        queryClient.invalidateQueries({ queryKey: rolesKeys.all }),
      ]);
      if (id === selfId) await refreshSession(services);
    },
  });
}

/**
 * `PATCH /users/:id/status`, optimista. Si falla, vuelve atrás y avisa con un mensaje claro del
 * código de la API (no puedes desactivarte, último superadministrador…). Si con el filtro activo la
 * fila deja de cumplirlo, sale cuando termina el refetch de `onSettled`.
 */
export function useChangeUserStatus() {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: UserStatus }) =>
      usersApi.changeStatus(api, id, status).then((response) => response.user),
    onMutate: ({ id, status }) => applyOptimistic(queryClient, new Map([[id, { status }]])),
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      notify.error(errorText(error));
    },
    onSuccess: (_user, { status }) =>
      notify.success(
        i18n.t(status === "ACTIVE" ? "users.toast.activated" : "users.toast.deactivated"),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: usersKeys.all }),
  });
}

export interface BulkResult {
  succeeded: string[];
  failed: { id: string; error: unknown }[];
}

/**
 * Activar o desactivar varios a la vez: una petición por usuario con `Promise.allSettled`, para que
 * un fallo no impida el resto. Optimista para todos; los que fallan vuelven a su estado anterior y
 * el aviso resume cuántos salieron bien y cuántos no.
 */
export function useBulkChangeStatus() {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      ids,
      status,
    }: {
      ids: string[];
      status: UserStatus;
    }): Promise<BulkResult> => {
      const settled = await Promise.allSettled(
        ids.map((id) => usersApi.changeStatus(api, id, status)),
      );
      const result: BulkResult = { succeeded: [], failed: [] };
      settled.forEach((outcome, index) => {
        const id = ids[index] ?? "";
        if (outcome.status === "fulfilled") result.succeeded.push(id);
        else result.failed.push({ id, error: outcome.reason });
      });
      return result;
    },
    onMutate: ({ ids, status }) =>
      applyOptimistic(queryClient, new Map(ids.map((id) => [id, { status }]))),
    onSuccess: (result, _variables, snapshot) => {
      // Los que fallaron no cambiaron: se restaura su estado anterior (el refetch lo confirma).
      if (result.failed.length > 0) {
        const failed = new Set(result.failed.map((item) => item.id));
        for (const [key, data] of snapshot.lists) {
          const original = new Map(data?.data.map((user) => [user.publicId, user]));
          queryClient.setQueryData<Page<UserListItem>>(key, (page) =>
            page
              ? {
                  ...page,
                  data: page.data.map((user) =>
                    failed.has(user.publicId) ? (original.get(user.publicId) ?? user) : user,
                  ),
                }
              : page,
          );
        }
        for (const [key, { id, data }] of snapshot.detail) {
          if (failed.has(id)) queryClient.setQueryData(key, data);
        }
      }
      const ok = result.succeeded.length;
      const failed = result.failed.length;
      if (failed === 0) notify.success(i18n.t("users.toast.bulkOk", { count: ok }));
      else if (ok === 0) notify.error(i18n.t("users.toast.bulkFailed", { failed }));
      else notify.warning(i18n.t("users.toast.bulkPartial", { ok, failed }));
    },
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      notify.error(errorText(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: usersKeys.all }),
  });
}

/**
 * `POST /users`. Sin optimismo (no hay fila que mostrar antes de que exista); refresca las listas.
 *
 * TanStack Query guarda el resultado de cada mutación en su caché. El enlace para elegir la contraseña vale por la
 * cuenta, así que no forma parte del resultado: se entrega aparte, solo a `onCreated`.
 */
export function useCreateUser(onCreated: (created: CreatedUser) => void) {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateUserInput) => {
      const { user, passwordResetLink } = await usersApi.create(api, input);
      onCreated({ email: user.email, passwordResetLink });
      return user;
    },
    onSuccess: () => notify.success(i18n.t("users.toast.created")),
    onSettled: () => queryClient.invalidateQueries({ queryKey: usersKeys.all }),
  });
}
