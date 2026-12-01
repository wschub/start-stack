import { useQuery } from "@tanstack/react-query";
import { useApi, useCan } from "@/app/hooks";
import type { Role } from "@/lib/api/types";
import { usersApi } from "../api";
import { usersKeys } from "../queryKeys";

/** Un usuario por id (el detalle que también mantienen al día las mutaciones). */
export function useUser(id: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: usersKeys.detail(id ?? ""),
    queryFn: () => usersApi.get(api, id ?? "").then((response) => response.user),
    enabled: id !== undefined,
  });
}

/** Los roles (hasta 100, el máximo de la API) para el filtro y el alta; solo con permiso para leerlos. */
export function useRoles() {
  const api = useApi();
  const can = useCan();
  const allowed = can("roles:read");
  const query = useQuery({
    queryKey: ["roles", "options"],
    enabled: allowed,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      api.list<Role>("/roles", { page: 1, pageSize: 100, sort: [{ field: "name" }] }, signal),
  });
  return {
    roles: query.data?.data ?? [],
    isLoading: allowed && query.isPending,
    /** La lista no se pudo cargar: sin ella no se pueden traducir nombres de rol a ids. */
    failed: allowed && query.isError,
    allowed,
  };
}
