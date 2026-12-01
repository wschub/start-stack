import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useApi, useCan } from "@/app/hooks";
import { rolesApi } from "../api";
import { rolesKeys } from "../queryKeys";

/**
 * El catálogo de permisos (`GET /permissions`) agrupado por módulo. El idioma va en la clave de caché:
 * al cambiarlo se vuelven a pedir las etiquetas en el idioma nuevo.
 */
export function usePermissions() {
  const api = useApi();
  const can = useCan();
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "es";
  const query = useQuery({
    queryKey: rolesKeys.permissions(language),
    enabled: can("roles:read"),
    staleTime: Infinity,
    queryFn: ({ signal }) => rolesApi.permissions(api, signal).then((response) => response.groups),
  });
  return { groups: query.data ?? [], isLoading: query.isPending, isError: query.isError };
}
