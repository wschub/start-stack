import "server-only";
import { redirect } from "next/navigation";
import type { ResourceDefinition } from "@/components/data-table/types";
import {
  mergeTableSearch,
  parseTableParams,
  type TableParams,
  tableParamsToSearch,
} from "@/components/data-table/url-state";
import { type Page, serializeListParams } from "@/lib/api/list-params";
import type { PermissionGroup, Role, Setting } from "@/lib/api/types";
import { ApiUnavailable } from "./api";
import { apiGet, redirectToLogin } from "./session";

export type RawSearchParams = Record<string, string | string[] | undefined>;

/** La dirección de una página con sus parámetros: para volver a ella después de entrar. */
export function withQuery(path: `/${string}`, raw: RawSearchParams | URLSearchParams) {
  const search = raw instanceof URLSearchParams ? raw : toSearch(raw);
  return `${path}${search.size > 0 ? `?${search}` : ""}` as const;
}

/** De un parámetro repetido vale el primero. */
function toSearch(raw: RawSearchParams): URLSearchParams {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) search.set(name, first);
  }
  return search;
}

export interface Listing<T> {
  params: TableParams;
  page: Page<T>;
}

/**
 * Una página de un listado, con los parámetros de la dirección. `forbidden`: la API no lo permite, aunque `/auth/me` dijera que
 * sí. Una página que ya no existe lleva a la última, y unos parámetros que la API rechaza, al listado sin ellos.
 */
export async function readListing<T>(
  path: `/${string}`,
  raw: RawSearchParams,
  resource: ResourceDefinition,
): Promise<Listing<T> | "forbidden"> {
  const search = toSearch(raw);
  const params = parseTableParams(search, resource);
  const response = await apiGet(path, serializeListParams(params));
  if (response.status === 401) redirectToLogin(withQuery(path, search));
  if (response.status === 403) return "forbidden";
  if (response.status === 400 && tableParamsToSearch(params).size > 0) redirect(path);
  if (!response.ok) throw new ApiUnavailable(false);

  const page = (await response.json()) as Page<T>;
  if (params.page > page.meta.totalPages) {
    redirect(withQuery(path, mergeTableSearch(search, { ...params, page: page.meta.totalPages })));
  }
  return { params, page };
}

/** Los ajustes, que son pocos y llegan todos. `forbidden`: la API no lo permite, aunque `/auth/me` dijera que sí. */
export async function readSettings(): Promise<Setting[] | "forbidden"> {
  const response = await apiGet("/settings");
  if (response.status === 401) redirectToLogin("/settings");
  if (response.status === 403) return "forbidden";
  if (!response.ok) throw new ApiUnavailable(false);
  return ((await response.json()) as { data: Setting[] }).data;
}

export interface RoleOption {
  publicId: string;
  name: string;
}

/** Los que pueden darse solos a una cuenta nueva: ni de sistema ni con permisos de escritura. La API lo vuelve a comprobar. */
const isAssignable = (role: Role) =>
  !role.isSystem && role.permissions.every((permission) => permission.endsWith(":read"));

/** Los roles (hasta 100, el máximo de la API) para elegir uno. `failed`: sin ellos, el resto de la página sirve igual. */
export async function readRoleOptions(
  which: "all" | "assignable" = "all",
): Promise<RoleOption[] | "failed"> {
  try {
    const query = serializeListParams({ page: 1, pageSize: 100, sort: [{ field: "name" }] });
    const response = await apiGet("/roles", query);
    if (!response.ok) return "failed";
    const { data } = (await response.json()) as Page<Role>;
    return data
      .filter((role) => which === "all" || isAssignable(role))
      .map(({ publicId, name }) => ({ publicId, name }));
  } catch {
    return "failed";
  }
}

/** El catálogo de permisos que define la API, con las etiquetas en el idioma de la petición. Solo se lee. */
export async function readPermissions(): Promise<PermissionGroup[] | "failed"> {
  try {
    const response = await apiGet("/permissions");
    if (!response.ok) return "failed";
    return ((await response.json()) as { groups: PermissionGroup[] }).groups;
  } catch {
    return "failed";
  }
}
