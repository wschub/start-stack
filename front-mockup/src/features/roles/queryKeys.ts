import type { ListParams } from "@/lib/api/list-params";

/**
 * Las claves de caché de roles. Todas cuelgan de `["roles"]`: invalidar esa raíz refresca las listas, los
 * detalles y también las opciones de rol de los filtros y del Sheet de usuarios (`["roles", "options"]`,
 * que usa `useRoles`).
 */
export const rolesKeys = {
  all: ["roles"] as const,
  lists: ["roles", "list"] as const,
  list: (params: ListParams) => ["roles", "list", params] as const,
  detail: (id: string) => ["roles", "detail", id] as const,
  options: ["roles", "options"] as const,
  /** El idioma va en la clave: las etiquetas de permisos salen en el idioma de la petición. */
  permissions: (language: string) => ["roles", "permissions", language] as const,
};
