import { beforeEach, describe, expect, it } from "vitest";
import { SyncRoleClaims } from "../../../../../../src/contexts/identity/application/services/sync-role-claims.ts";
import { Role } from "../../../../../../src/contexts/identity/domain/aggregates/role.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

async function userWithRoles(
  users: InMemoryUserRepository,
  roles: InMemoryRoleRepository,
  identity: FakeIdentityProvider,
  name: string,
  roleNames: string[],
): Promise<User> {
  identity.addAccount(`uid-${name}`, `${name}@example.com`);
  const user = User.create({
    email: `${name}@example.com`,
    firebaseUid: `uid-${name}`,
    authProvider: "password",
    firstName: "Ana",
    lastName: "Gómez",
  });
  await users.add(user);
  const ids: string[] = [];
  for (const roleName of roleNames) {
    const role = (await roles.findByName(roleName)) ?? Role.create({ name: roleName });
    await roles.add(role).catch(() => undefined);
    ids.push(role.publicId);
  }
  await roles.setUserRoles(user.publicId, ids);
  return user;
}

describe("SyncRoleClaims", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let errors: { error: unknown; userPublicId: string }[];
  let sync: SyncRoleClaims;

  beforeEach(() => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    errors = [];
    sync = new SyncRoleClaims({
      users,
      roles,
      identity,
      onError: (error, userPublicId) => errors.push({ error, userPublicId }),
    });
  });

  it("guarda userId (publicId) y los nombres de los roles, sin permisos", async () => {
    const ana = await userWithRoles(users, roles, identity, "ana", ["Soporte", "Ventas"]);

    await sync.syncUser(ana.publicId);

    const claims = identity.accounts.get("uid-ana")?.claims;
    expect(claims?.userId).toBe(ana.publicId);
    expect([...(claims?.roles ?? [])].sort()).toEqual(["Soporte", "Ventas"]);
    expect(Object.keys(claims ?? {}).sort()).toEqual(["roles", "userId"]);
  });

  it("un usuario sin roles queda con la lista vacía", async () => {
    const ana = await userWithRoles(users, roles, identity, "ana", []);

    await sync.syncUser(ana.publicId);

    expect(identity.accounts.get("uid-ana")?.claims).toEqual({ userId: ana.publicId, roles: [] });
  });

  it("si el proveedor falla lo registra y no lanza", async () => {
    const ana = await userWithRoles(users, roles, identity, "ana", ["Soporte"]);
    identity.failNext.setRoleClaims = new Error("sin red");

    await expect(sync.syncUser(ana.publicId)).resolves.toBeUndefined();

    expect(errors).toHaveLength(1);
    expect(errors[0]?.userPublicId).toBe(ana.publicId);
  });

  it("un usuario desconocido no es un error", async () => {
    await expect(sync.syncUser("00000000-0000-4000-8000-00000000dead")).resolves.toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("syncUsers sincroniza a todos y los fallos de uno no detienen a los demás", async () => {
    const ana = await userWithRoles(users, roles, identity, "ana", ["Soporte"]);
    const beto = await userWithRoles(users, roles, identity, "beto", ["Soporte"]);
    const carla = await userWithRoles(users, roles, identity, "carla", ["Soporte"]);
    identity.accounts.delete("uid-beto");

    await sync.syncUsers([ana.publicId, beto.publicId, carla.publicId]);

    expect(identity.accounts.get("uid-ana")?.claims?.roles).toEqual(["Soporte"]);
    expect(identity.accounts.get("uid-carla")?.claims?.roles).toEqual(["Soporte"]);
    expect(errors.map((item) => item.userPublicId)).toEqual([beto.publicId]);
  });

  it("limita la concurrencia", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 9; i += 1) {
      ids.push((await userWithRoles(users, roles, identity, `u${i}`, ["Soporte"])).publicId);
    }
    let running = 0;
    let peak = 0;
    const original = identity.setRoleClaims.bind(identity);
    identity.setRoleClaims = async (uid, claims) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await original(uid, claims);
      running -= 1;
    };
    const limited = new SyncRoleClaims({
      users,
      roles,
      identity,
      onError: () => undefined,
      concurrency: 3,
    });

    await limited.syncUsers(ids);

    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });
});
