import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/app/hooks";
import type { FilterValue } from "@/lib/api/list-params";

/**
 * El total de un listado sin traer filas: pide una página de 1 elemento y lee `meta.total`
 * (docs/list-contract.md). Así los KPIs salen de los endpoints que ya existen.
 */
export function useTotal(
  path: string,
  filter: Record<string, FilterValue> | undefined,
  enabled: boolean,
) {
  const api = useApi();
  return useQuery({
    queryKey: ["total", path, filter ?? null],
    enabled,
    queryFn: async ({ signal }) =>
      (await api.list(path, { page: 1, pageSize: 1, filter }, signal)).meta.total,
  });
}
