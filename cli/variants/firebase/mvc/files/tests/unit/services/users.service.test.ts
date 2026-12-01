import { describe, expect, it } from "vitest";
import { User } from "../../../src/data/models/user.entity.ts";
import { createRolesService } from "../../../src/services/roles.service.ts";
import { createUsersService } from "../../../src/services/users.service.ts";
import { InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../../helpers/role-fakes.ts";

function setup() {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const rolesService = createRolesService({ roles, users, registry: testRegistry() });
  const service = createUsersService({ users, roles: rolesService });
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
  it("pagina, ordena por correo y limita el tamaño de página", async () => {
    const { service, make } = setup();
    for (const email of ["c@x.com", "a@x.com", "b@x.com"]) await make(email);

    const page = await service.list({ page: 2, pageSize: 2 });

    expect(page.total).toBe(3);
    expect(page.items.map((user) => user.email)).toEqual(["c@x.com"]);
    expect((await service.list({ pageSize: 500 })).pageSize).toBe(100);
  });

  it("busca por correo, nombre o apellido sin distinguir mayúsculas", async () => {
    const { service, make } = setup();
    await make("ana@x.com", "Ana");
    await make("luis@x.com", "Luis");
    expect((await service.list({ search: "  LUIS " })).items.map((user) => user.email)).toEqual([
      "luis@x.com",
    ]);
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
