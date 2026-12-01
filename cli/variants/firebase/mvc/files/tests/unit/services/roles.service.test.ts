import { describe, expect, it } from "vitest";
import { Role } from "../../../src/data/models/role.ts";
import { User } from "../../../src/data/models/user.entity.ts";
import { createRolesService } from "../../../src/services/roles.service.ts";
import { InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../../helpers/role-fakes.ts";

function setup() {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const registry = testRegistry();
  const service = createRolesService({ roles, users, registry });
  const make = async (email: string) => {
    const user = User.create({
      email,
      firebaseUid: `uid-${email}`,
      authProvider: "password",
      firstName: "Ana",
      lastName: "G",
    });
    await users.add(user);
    return user;
  };
  return { service, roles, users, make };
}

describe("rolesService: roles", () => {
  it("no crea un rol con permisos que no existen", async () => {
    const { service } = setup();
    await expect(
      service.create({ name: "Ventas", permissions: ["nope:read"] }),
    ).rejects.toMatchObject({
      code: "UNKNOWN_PERMISSION",
    });
  });

  it("el rol de sistema no se edita ni se borra", async () => {
    const { service } = setup();
    await expect(service.update(SUPER_ADMIN_ID, { name: "Otro" })).rejects.toMatchObject({
      code: "SYSTEM_ROLE_IMMUTABLE",
    });
    await expect(service.remove(SUPER_ADMIN_ID)).rejects.toMatchObject({
      code: "SYSTEM_ROLE_IMMUTABLE",
    });
  });

  it("un rol inexistente da ROLE_NOT_FOUND", async () => {
    const { service } = setup();
    await expect(service.get("00000000-0000-4000-8000-00000000dead")).rejects.toMatchObject({
      code: "ROLE_NOT_FOUND",
    });
  });

  it("los permisos efectivos siguen el catálogo y el superadministrador los tiene todos", async () => {
    const { service, make, roles } = setup();
    const user = await make("ana@example.com");
    await roles.setUserRoles(user.publicId, [SUPER_ADMIN_ID]);
    const access = await service.getUserAccess(user.publicId);
    expect(access.isSuperAdmin).toBe(true);
    expect(access.permissions).toEqual(testRegistry().keys());
  });
});

describe("rolesService.assignUserRoles", () => {
  it("solo un superadministrador concede el rol de superadministrador", async () => {
    const { service, make, roles } = setup();
    const actor = await make("manager@example.com");
    const target = await make("ana@example.com");
    const role = Role.create({ name: "Gestor", permissions: ["roles:assign"] });
    await roles.add(role);
    await roles.setUserRoles(actor.publicId, [role.publicId]);

    await expect(
      service.assignUserRoles({
        actorPublicId: actor.publicId,
        userPublicId: target.publicId,
        roleIds: [SUPER_ADMIN_ID],
      }),
    ).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
  });

  it("nunca se retira el último superadministrador activo", async () => {
    const { service, make, roles } = setup();
    const root = await make("root@example.com");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);

    await expect(
      service.assignUserRoles({
        actorPublicId: root.publicId,
        userPublicId: root.publicId,
        roleIds: [],
      }),
    ).rejects.toMatchObject({ code: "LAST_SUPER_ADMIN" });
  });

  it("un rol desconocido se rechaza sin cambiar nada", async () => {
    const { service, make } = setup();
    const root = await make("root@example.com");
    await expect(
      service.assignUserRoles({
        actorPublicId: root.publicId,
        userPublicId: root.publicId,
        roleIds: ["nope"],
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_ROLE" });
  });
});
