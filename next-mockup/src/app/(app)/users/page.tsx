import { Forbidden, PrivatePage } from "@/components/layout/private-page";
import { UsersScreen } from "@/features/users/components/users-screen";
import { usersResource } from "@/features/users/resource";
import type { UserRow } from "@/features/users/users-api";
import type { UserListItem } from "@/lib/api/types";
import { type RawSearchParams, readListing, readRoleOptions, withQuery } from "@/server/lists";
import { requireSession } from "@/server/session";

/** Lo que usa la tabla, y nada más: ni teléfono ni país. */
const toRow = (user: UserListItem): UserRow => ({
  publicId: user.publicId,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  status: user.status,
  roles: user.roles,
  createdAt: user.createdAt,
});

export default async function Page({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const search = await searchParams;
  const me = await requireSession(withQuery("/users", search));
  const can = (permission: string) => me.permissions.includes(permission);
  // Antes de pedir ningún dato. La API lo vuelve a comprobar.
  const listing = can("users:read") ? await readUsers(search, can("roles:read")) : "forbidden";
  return (
    <PrivatePage me={me}>
      {listing === "forbidden" ? (
        <Forbidden />
      ) : (
        <UsersScreen
          {...listing}
          actor={{
            publicId: me.user.publicId,
            isSuperAdmin: me.roles.includes("SUPER_ADMIN"),
            canCreate: can("users:manage"),
            canUpdate: can("users:update"),
            canAssignRoles: can("roles:assign"),
          }}
        />
      )}
    </PrivatePage>
  );
}

/** Los usuarios y los roles para elegir, a la vez. */
async function readUsers(search: RawSearchParams, withRoles: boolean) {
  const [listing, roles] = await Promise.all([
    readListing<UserListItem>("/users", search, usersResource),
    withRoles ? readRoleOptions() : undefined,
  ]);
  if (listing === "forbidden") return listing;
  const { params, page } = listing;
  return {
    params,
    page: { ...page, data: page.data.map(toRow) },
    roles: roles === "failed" ? undefined : roles,
  };
}
