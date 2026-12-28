import { Forbidden, PrivatePage } from "@/components/layout/private-page";
import { RolesScreen } from "@/features/roles/components/roles-screen";
import { rolesResource } from "@/features/roles/resource";
import type { RoleRow } from "@/features/roles/roles-api";
import type { Role } from "@/lib/api/types";
import { type RawSearchParams, readListing, readPermissions, withQuery } from "@/server/lists";
import { requireSession } from "@/server/session";

const toRow = (role: Role): RoleRow => ({
  publicId: role.publicId,
  name: role.name,
  description: role.description,
  isSystem: role.isSystem,
  permissions: role.permissions,
  userCount: role.userCount,
  createdAt: role.createdAt,
});

export default async function Page({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const search = await searchParams;
  const me = await requireSession(withQuery("/roles", search));
  const canManage = me.permissions.includes("roles:manage");
  // Antes de pedir ningún dato. La API lo vuelve a comprobar.
  const listing = me.permissions.includes("roles:read")
    ? await readRoles(search, canManage)
    : "forbidden";
  return (
    <PrivatePage me={me}>
      {listing === "forbidden" ? <Forbidden /> : <RolesScreen {...listing} canManage={canManage} />}
    </PrivatePage>
  );
}

/** Los roles y, solo para quien puede editarlos, el catálogo de permisos. A la vez. */
async function readRoles(search: RawSearchParams, withCatalog: boolean) {
  const [listing, groups] = await Promise.all([
    readListing<Role>("/roles", search, rolesResource),
    withCatalog ? readPermissions() : undefined,
  ]);
  if (listing === "forbidden") return listing;
  const { params, page } = listing;
  return {
    params,
    page: { ...page, data: page.data.map(toRow) },
    groups: groups === "failed" ? undefined : groups,
  };
}
