import { beforeEach, describe, expect, it } from "vitest";
import { CreateUserAsAdmin } from "../../../../../../src/contexts/identity/application/commands/create-user-as-admin.command.ts";
import { GetUserAccess } from "../../../../../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { Role } from "../../../../../../src/contexts/identity/domain/aggregates/role.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import {
  InMemoryRoleRepository,
  SUPER_ADMIN_ID,
  testRegistry,
} from "../../../../../helpers/role-fakes.ts";

const input = {
  email: "Nuevo@Example.com",
  password: "una-clave-bastante-larga",
  firstName: "Nuevo",
  lastName: "Usuario",
};

describe("CreateUserAsAdmin", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let hasher: FakePasswordHasher;
  let create: CreateUserAsAdmin;
  let actorId: string;
  let support: Role;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    hasher = new FakePasswordHasher();
    create = new CreateUserAsAdmin({
      users,
      roles,
      hasher,
      getUserAccess: new GetUserAccess({ roles, registry: testRegistry() }),
    });
    const actor = User.create({
      email: "root@example.com",
      passwordHash: "h",
      firstName: "Root",
      lastName: "Admin",
    });
    await users.add(actor);
    await roles.setUserRoles(actor.publicId, [SUPER_ADMIN_ID]);
    actorId = actor.publicId;
    support = Role.create({ name: "Soporte" });
    await roles.add(support);
  });

  it("crea el usuario con la contraseña hasheada y devuelve sus datos públicos", async () => {
    const result = await create.execute({ ...input, actorPublicId: actorId });

    expect(result).toMatchObject({ email: "nuevo@example.com", status: "ACTIVE" });
    expect((await users.findByEmail("nuevo@example.com"))?.passwordHash).toBe(
      "hashed:una-clave-bastante-larga",
    );
    expect(JSON.stringify(result)).not.toMatch(/hash|una-clave/);
  });

  it("el alta por un administrador obliga a cambiar la contraseña inicial al entrar", async () => {
    const result = await create.execute({ ...input, actorPublicId: actorId });

    expect(result.mustChangePassword).toBe(true);
    expect((await users.findByEmail("nuevo@example.com"))?.mustChangePassword).toBe(true);
  });

  it("asigna los roles pedidos", async () => {
    const result = await create.execute({
      ...input,
      actorPublicId: actorId,
      roleIds: [support.publicId],
    });

    expect((await roles.findByUser(result.publicId)).map((role) => role.name)).toEqual(["Soporte"]);
  });

  it("una contraseña débil se rechaza sin hashear ni guardar", async () => {
    await expect(
      create.execute({ ...input, password: "corta", actorPublicId: actorId }),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    expect(hasher.hashCalls).toBe(0);
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });

  it("un correo repetido es 409 EMAIL_ALREADY_EXISTS", async () => {
    await create.execute({ ...input, actorPublicId: actorId });

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toMatchObject({
      kind: "conflict",
      code: "EMAIL_ALREADY_EXISTS",
    });
  });

  it("un rol desconocido se rechaza antes de crear nada", async () => {
    await expect(
      create.execute({
        ...input,
        actorPublicId: actorId,
        roleIds: ["00000000-0000-4000-8000-00000000dead"],
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_ROLE" });
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });

  it("solo un superadministrador puede crear a otro superadministrador", async () => {
    const plain = User.create({
      email: "plain@example.com",
      passwordHash: "h",
      firstName: "P",
      lastName: "L",
    });
    await users.add(plain);

    await expect(
      create.execute({ ...input, actorPublicId: plain.publicId, roleIds: [SUPER_ADMIN_ID] }),
    ).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });
});
