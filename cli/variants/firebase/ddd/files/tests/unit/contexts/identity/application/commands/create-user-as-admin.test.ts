import { beforeEach, describe, expect, it } from "vitest";
import { CreateUserAsAdmin } from "../../../../../../src/contexts/identity/application/commands/create-user-as-admin.command.ts";
import { GetUserAccess } from "../../../../../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { SyncRoleClaims } from "../../../../../../src/contexts/identity/application/services/sync-role-claims.ts";
import { Role } from "../../../../../../src/contexts/identity/domain/aggregates/role.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import {
  InMemoryRoleRepository,
  SUPER_ADMIN_ID,
  testRegistry,
} from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

const input = { email: "Nuevo@Example.com", firstName: "Nuevo", lastName: "Usuario" };

describe("CreateUserAsAdmin", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let claimErrors: unknown[];
  let create: CreateUserAsAdmin;
  let actorId: string;
  let supportRole: Role;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    claimErrors = [];
    const getUserAccess = new GetUserAccess({ roles, registry: testRegistry() });
    create = new CreateUserAsAdmin({
      users,
      roles,
      identity,
      getUserAccess,
      claims: new SyncRoleClaims({
        users,
        roles,
        identity,
        onError: (error) => claimErrors.push(error),
      }),
    });
    const actor = User.create({
      email: "root@example.com",
      firebaseUid: "uid-root",
      authProvider: "password",
      firstName: "Root",
      lastName: "Admin",
    });
    await users.add(actor);
    await roles.setUserRoles(actor.publicId, [SUPER_ADMIN_ID]);
    actorId = actor.publicId;
    supportRole = Role.create({ name: "Soporte" });
    await roles.add(supportRole);
  });

  it("crea la cuenta en el proveedor, el usuario local y devuelve un enlace de reset", async () => {
    const result = await create.execute({ ...input, actorPublicId: actorId });

    expect(result.user).toMatchObject({ email: "nuevo@example.com", status: "ACTIVE" });
    expect(result.passwordResetLink).toContain("nuevo%40example.com");
    const stored = await users.findByEmail("nuevo@example.com");
    expect(stored?.firebaseUid).toBe("fake-uid-1");
    expect(stored?.authProvider).toBe("password");
    expect(JSON.stringify(result)).not.toContain("fake-uid-1");
  });

  it("quien no es superadministrador crea el usuario, pero no se genera ni se devuelve el enlace", async () => {
    const manager = User.create({
      email: "gestor@example.com",
      firebaseUid: "uid-gestor",
      authProvider: "password",
      firstName: "Ges",
      lastName: "Tor",
    });
    await users.add(manager);
    let generated = 0;
    identity.generatePasswordResetLink = async () => {
      generated += 1;
      return "https://auth.example.test/reset";
    };

    const result = await create.execute({ ...input, actorPublicId: manager.publicId });

    expect(result.user.email).toBe("nuevo@example.com");
    expect(result).not.toHaveProperty("passwordResetLink");
    expect(generated).toBe(0);
    expect(await users.findByEmail("nuevo@example.com")).not.toBeNull();
  });

  it("asigna los roles pedidos y escribe los claims después", async () => {
    const result = await create.execute({
      ...input,
      actorPublicId: actorId,
      roleIds: [supportRole.publicId],
    });

    const granted = await roles.findByUser(result.user.publicId);
    expect(granted.map((role) => role.name)).toEqual(["Soporte"]);
    expect(identity.accounts.get("fake-uid-1")?.claims).toEqual({
      userId: result.user.publicId,
      roles: ["Soporte"],
    });
  });

  it("rechaza un rol desconocido sin crear nada en el proveedor", async () => {
    await expect(
      create.execute({
        ...input,
        actorPublicId: actorId,
        roleIds: ["00000000-0000-4000-8000-00000000dead"],
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_ROLE" });
    expect(identity.accounts.size).toBe(0);
  });

  it("solo un superadministrador puede crear a otro", async () => {
    const plain = User.create({
      email: "plain@example.com",
      firebaseUid: "uid-plain",
      authProvider: "password",
      firstName: "P",
      lastName: "L",
    });
    await users.add(plain);

    await expect(
      create.execute({ ...input, actorPublicId: plain.publicId, roleIds: [SUPER_ADMIN_ID] }),
    ).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
    expect(identity.accounts.size).toBe(0);
  });

  it("un email que ya existe en el proveedor responde 409 con código estable", async () => {
    identity.addAccount("uid-viejo", "nuevo@example.com");

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toMatchObject({
      kind: "conflict",
      code: "IDENTITY_EMAIL_ALREADY_EXISTS",
    });
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });

  it("un email que ya existe en la base responde 409 sin tocar el proveedor", async () => {
    await create.execute({ ...input, actorPublicId: actorId });
    const before = identity.accounts.size;

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toMatchObject({
      kind: "conflict",
      code: "EMAIL_ALREADY_EXISTS",
    });
    expect(identity.accounts.size).toBe(before);
  });

  it("si falla el guardado en la base borra la cuenta del proveedor", async () => {
    users.add = async () => {
      throw new Error("base caída");
    };

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toThrow(
      "base caída",
    );

    expect(identity.deleted).toEqual(["fake-uid-1"]);
    expect(identity.accounts.has("fake-uid-1")).toBe(false);
  });

  it("si falla el guardado y también el borrado, propaga el error original", async () => {
    users.add = async () => {
      throw new Error("base caída");
    };
    identity.deleteUser = async () => {
      throw new Error("proveedor caído");
    };

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toThrow(
      "base caída",
    );
  });

  it("si falla el enlace de reset borra la cuenta del proveedor y no guarda nada", async () => {
    identity.generatePasswordResetLink = async () => {
      throw new Error("sin enlace");
    };

    await expect(create.execute({ ...input, actorPublicId: actorId })).rejects.toThrow(
      "sin enlace",
    );

    expect(identity.deleted).toEqual(["fake-uid-1"]);
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });

  it("si fallan los claims el usuario queda creado y el fallo se registra", async () => {
    identity.failNext.setRoleClaims = new Error("sin red");

    const result = await create.execute({ ...input, actorPublicId: actorId });

    expect(await users.findByEmail("nuevo@example.com")).not.toBeNull();
    expect(result.passwordResetLink).toBeTruthy();
    expect(claimErrors).toHaveLength(1);
    expect(identity.deleted).toEqual([]);
  });
});
