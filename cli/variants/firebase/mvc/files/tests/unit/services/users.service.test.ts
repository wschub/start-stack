import { beforeEach, describe, expect, it } from "vitest";
import type { ListQuery } from "../../../src/lib/pagination.ts";
import { User } from "../../../src/data/models/user.entity.ts";
import { createIdentitySync } from "../../../src/services/identity-sync.service.ts";
import { createRolesService } from "../../../src/services/roles.service.ts";
import { createUsersService } from "../../../src/services/users.service.ts";
import { InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../helpers/session-fakes.ts";

const NOW = new Date("2026-12-01T10:00:00Z");
const query = (overrides: Partial<ListQuery> = {}): ListQuery => ({
  page: 1,
  pageSize: 20,
  sort: [{ field: "email", direction: "asc" }],
  q: undefined,
  filters: {},
  ...overrides,
});

function setup() {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const rolesService = createRolesService({ roles, users, registry: testRegistry() });
  const service = createUsersService({
    users,
    roles: rolesService,
    now: () => NOW,
  });
  const make = async (email: string, first = "Ana") => {
    const user = User.create({
      email,
      firebaseUid: `uid-${email}`,
      authProvider: "password",
      firstName: first,
      lastName: "Gómez",
    });
    await users.add(user);
    return user;
  };
  return { service, users, roles, make };
}

describe("usersService.list", () => {
  it("devuelve el sobre { data, meta }, pagina y una página más allá del final es válida", async () => {
    const { service, make } = setup();
    for (const email of ["c@x.com", "a@x.com", "b@x.com"]) await make(email);

    const page = await service.list(query({ page: 2, pageSize: 2 }));
    const beyond = await service.list(query({ page: 9, pageSize: 2 }));

    expect(page.meta).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(page.data.map((user) => user.email)).toEqual(["c@x.com"]);
    expect(beyond).toEqual({ data: [], meta: { page: 9, pageSize: 2, total: 3, totalPages: 2 } });
  });

  it("busca con q, ordena y filtra; cada elemento trae sus roles", async () => {
    const { service, make, users } = setup();
    await make("ana@x.com", "Ana");
    const luis = await make("luis@x.com", "Luis");
    await users.update(luis.deactivate());

    const byQ = await service.list(query({ q: "LUIS" }));
    const desc = await service.list(query({ sort: [{ field: "email", direction: "desc" }] }));
    const inactive = await service.list(query({ filters: { status: "INACTIVE" } }));

    expect(byQ.data.map((user) => user.email)).toEqual(["luis@x.com"]);
    expect(desc.data.map((user) => user.email)).toEqual(["luis@x.com", "ana@x.com"]);
    expect(inactive.data.map((user) => user.email)).toEqual(["luis@x.com"]);
    expect(byQ.data[0]?.roles).toEqual([]);
  });
});

describe("usersService.updateProfile", () => {
  it("guarda solo lo que cambia y no toca correo ni estado; un valor inválido no guarda nada", async () => {
    const { service, make, users } = setup();
    const ana = await make("ana@x.com");

    const result = await service.updateProfile({
      userPublicId: ana.publicId,
      changes: { firstName: "Anita", mobilePhone: "+573001234567" },
    });

    expect(result).toMatchObject({ email: "ana@x.com", firstName: "Anita", status: "ACTIVE" });
    await expect(
      service.updateProfile({ userPublicId: ana.publicId, changes: { mobilePhone: "123" } }),
    ).rejects.toMatchObject({ code: "INVALID_PHONE" });
    expect((await users.findByPublicId(ana.publicId))?.mobilePhone).toBe("+573001234567");
    await expect(
      service.updateProfile({
        userPublicId: "00000000-0000-4000-8000-00000000dead",
        changes: { firstName: "X" },
      }),
    ).rejects.toMatchObject({ kind: "not_found", code: "USER_NOT_FOUND" });
  });
});

describe("usersService.changeStatus", () => {
  it("nadie se desactiva a sí mismo", async () => {
    const { service, make } = setup();
    const user = await make("ana@x.com");
    await expect(
      service.changeStatus({
        actorPublicId: user.publicId,
        userPublicId: user.publicId,
        status: "INACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CANNOT_DEACTIVATE_SELF" });
  });

  it("solo un superadministrador puede tocar a otro superadministrador", async () => {
    const { service, make, roles } = setup();
    const root = await make("root@x.com");
    const other = await make("other@x.com");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);
    await roles.setUserRoles(other.publicId, [SUPER_ADMIN_ID]);
    const manager = await make("manager@x.com");
    await expect(
      service.changeStatus({
        actorPublicId: manager.publicId,
        userPublicId: root.publicId,
        status: "INACTIVE",
      }),
    ).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
  });

  it("cambia el estado y lo guarda; con el mismo estado no toca nada", async () => {
    const { service, make, users } = setup();
    const user = await make("ana@x.com");
    const changed = await service.changeStatus({
      actorPublicId: "otro",
      userPublicId: user.publicId,
      status: "INACTIVE",
    });
    expect(changed.status).toBe("INACTIVE");
    expect((await users.findByPublicId(user.publicId))?.status).toBe("INACTIVE");
    expect(
      (
        await service.changeStatus({
          actorPublicId: "otro",
          userPublicId: user.publicId,
          status: "INACTIVE",
        })
      ).status,
    ).toBe("INACTIVE");
  });

  it("un usuario inexistente da USER_NOT_FOUND", async () => {
    const { service } = setup();
    await expect(
      service.changeStatus({ actorPublicId: "x", userPublicId: "y", status: "ACTIVE" }),
    ).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });
});

describe("usersService.changeStatus: reparar una cuenta activa en la base y deshabilitada en Firebase", () => {
  let identity: FakeIdentityProvider;
  let service: ReturnType<typeof createUsersService>;
  let users: InMemoryUserRepository;
  let root: User;
  let ana: User;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    const roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    service = createUsersService({
      users,
      roles: createRolesService({ roles, users, registry: testRegistry() }),
      accounts: createIdentitySync({ users, roles, identity, onError: () => {} }),
    });
    const newUser = async (name: string) => {
      identity.addAccount(`uid-${name}`, `${name}@example.com`);
      const user = User.create({
        email: `${name}@example.com`,
        firebaseUid: `uid-${name}`,
        authProvider: "password",
        firstName: "Ana",
        lastName: "Gómez",
      });
      await users.add(user);
      return user;
    };
    root = await newUser("root");
    ana = await newUser("ana");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);
  });

  const activate = (actor: User, target: User) =>
    service.changeStatus({
      actorPublicId: actor.publicId,
      userPublicId: target.publicId,
      status: "ACTIVE",
    });

  it("pedir ACTIVE la vuelve a habilitar, sin tocar el usuario local", async () => {
    await identity.setDisabled("uid-ana", true);

    await activate(root, ana);

    expect(identity.accounts.get("uid-ana")?.disabled).toBe(false);
    expect((await users.findByPublicId(ana.publicId))?.updatedAt).toEqual(ana.updatedAt);
  });

  it("nadie rehabilita su propia cuenta", async () => {
    await identity.setDisabled("uid-ana", true);

    await activate(ana, ana);

    expect(identity.accounts.get("uid-ana")?.disabled).toBe(true);
  });

  it("solo un superadministrador rehabilita a otro", async () => {
    await identity.setDisabled("uid-root", true);

    await expect(activate(ana, root)).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
    expect(identity.accounts.get("uid-root")?.disabled).toBe(true);
  });
});
