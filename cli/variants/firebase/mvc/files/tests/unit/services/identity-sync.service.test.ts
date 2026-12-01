import { beforeEach, describe, expect, it } from "vitest";
import { Role } from "../../../src/data/models/role.ts";
import { User } from "../../../src/data/models/user.entity.ts";
import { createIdentitySync } from "../../../src/services/identity-sync.service.ts";
import { InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../helpers/session-fakes.ts";

describe("identitySync", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let errors: { error: unknown; userPublicId: string }[];
  let sync: ReturnType<typeof createIdentitySync>;

  const newUser = async (name: string, roleNames: string[] = []): Promise<User> => {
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
  };

  beforeEach(() => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    errors = [];
    sync = createIdentitySync({
      users,
      roles,
      identity,
      onError: (error, userPublicId) => errors.push({ error, userPublicId }),
    });
  });

  it("guarda userId (publicId) y los nombres de los roles, sin permisos", async () => {
    const ana = await newUser("ana", ["Soporte", "Ventas"]);

    await sync.syncUser(ana.publicId);

    const claims = identity.accounts.get("uid-ana")?.claims;
    expect(claims?.userId).toBe(ana.publicId);
    expect([...(claims?.roles ?? [])].sort()).toEqual(["Soporte", "Ventas"]);
    expect(Object.keys(claims ?? {}).sort()).toEqual(["roles", "userId"]);
  });

  it("un usuario sin roles queda con la lista vacía y uno desconocido no es un error", async () => {
    const ana = await newUser("ana");

    await sync.syncUser(ana.publicId);
    await sync.syncUser("00000000-0000-4000-8000-00000000dead");

    expect(identity.accounts.get("uid-ana")?.claims).toEqual({ userId: ana.publicId, roles: [] });
    expect(errors).toEqual([]);
  });

  it("si el proveedor falla lo registra y no lanza", async () => {
    const ana = await newUser("ana", ["Soporte"]);
    identity.failNext.setRoleClaims = new Error("sin red");

    await expect(sync.syncUser(ana.publicId)).resolves.toBeUndefined();

    expect(errors.map((item) => item.userPublicId)).toEqual([ana.publicId]);
  });

  it("syncUsers sincroniza a todos y el fallo de uno no detiene a los demás", async () => {
    const ana = await newUser("ana", ["Soporte"]);
    const beto = await newUser("beto", ["Soporte"]);
    const carla = await newUser("carla", ["Soporte"]);
    identity.accounts.delete("uid-beto");

    await sync.syncUsers([ana.publicId, beto.publicId, carla.publicId]);

    expect(identity.accounts.get("uid-ana")?.claims?.roles).toEqual(["Soporte"]);
    expect(identity.accounts.get("uid-carla")?.claims?.roles).toEqual(["Soporte"]);
    expect(errors.map((item) => item.userPublicId)).toEqual([beto.publicId]);
  });

  it("limita la concurrencia", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 9; i += 1) ids.push((await newUser(`u${i}`, ["Soporte"])).publicId);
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
    const limited = createIdentitySync({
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

  describe("statusChanged", () => {
    it("desactivar deshabilita la cuenta y revoca sus sesiones; reactivar la habilita", async () => {
      const ana = await newUser("ana");

      await sync.statusChanged(ana.deactivate());
      expect(identity.accounts.get("uid-ana")).toMatchObject({ disabled: true, revocations: 1 });
      await sync.statusChanged(ana);
      expect(identity.accounts.get("uid-ana")?.disabled).toBe(false);
    });

    it("si el proveedor falla lo registra y no lanza", async () => {
      const ana = await newUser("ana");
      identity.failNext.setDisabled = new Error("sin red");

      await expect(sync.statusChanged(ana.deactivate())).resolves.toBeUndefined();

      expect(errors).toHaveLength(1);
    });
  });
});
