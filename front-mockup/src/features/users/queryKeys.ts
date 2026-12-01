import type { ListParams } from "@/lib/api/list-params";

/**
 * Las claves de caché de usuarios, en un solo sitio. Todas cuelgan de `["users"]`: invalidar esa raíz
 * refresca cualquier lista o detalle, y las mutaciones tocan solo `lists` y `detail`.
 */
export const usersKeys = {
  all: ["users"] as const,
  lists: ["users", "list"] as const,
  list: (params: ListParams) => ["users", "list", params] as const,
  detail: (id: string) => ["users", "detail", id] as const,
};
