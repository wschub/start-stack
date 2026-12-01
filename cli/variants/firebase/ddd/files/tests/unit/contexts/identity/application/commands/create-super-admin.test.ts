import { beforeEach, describe, expect, it } from "vitest";
import { CreateSuperAdmin } from "../../../../../../src/contexts/identity/application/commands/create-super-admin.command.ts";
import { SyncRoleClaims } from "../../../../../../src/contexts/identity/application/services/sync-role-claims.ts";
import { Role } from "../../../../../../src/contexts/identity/domain/aggregates/role.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { AppError } from "../../../../../../src/shared/errors/app-error.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID } from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

const input = {
  email: "Root@Example.com",
  password: "una-clave-bastante-larga",
  firstName: "Root",
  lastName: "Admin",
};

describe("CreateSuperAdmin", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let createSuperAdmin: CreateSuperAdmin;

  beforeEach(() => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    createSuperAdmin = new CreateSuperAdmin({
      users,
      roles,
      identity,
      claims: new SyncRoleClaims({ users, roles, identity, onError: () => undefined }),
    });
  });

  it("crea la cuenta en el proveedor, el usuario local y le concede SUPER_ADMIN", async () => {
    const result = await createSuperAdmin.execute(input);

    expect(result).toMatchObject({ created: true, linked: false });
    expect(result.user).toMatchObject({ email: "root@example.com", status: "ACTIVE" });
    expect(JSON.stringify(result)).not.toContain("una-clave");
    expect((await users.findByEmail("root@example.com"))?.firebaseUid).toBe("fake-uid-1");
    const granted = await roles.findByUser(result.user.publicId);
    expect(granted.map((role) => role.publicId)).toEqual([SUPER_ADMIN_ID]);
  });

  it("escribe los claims con el rol SUPER_ADMIN", async () => {
    const result = await createSuperAdmin.execute(input);

    expect(identity.accounts.get("fake-uid-1")?.claims).toEqual({
      userId: result.user.publicId,
      roles: ["SUPER_ADMIN"],
    });
  });

  it("si la cuenta ya existe en el proveedor la enlaza por email, sin crear otra ni cambiar su clave", async () => {
    identity.addAccount("uid-existente", "root@example.com", "google.com");

    const result = await createSuperAdmin.execute(input);

    expect(result).toMatchObject({ created: true, linked: true });
    const stored = await users.findByEmail("root@example.com");
    expect(stored).toMatchObject({ firebaseUid: "uid-existente", authProvider: "google.com" });
    expect(identity.accounts.size).toBe(1);
  });

  it("si el usuario local ya existe le concede el rol sin tocar la cuenta ni sus otros roles", async () => {
    const existing = User.create({
      email: "root@example.com",
      firebaseUid: "uid-root",
      authProvider: "password",
      firstName: "Root",
      lastName: "Admin",
    });
    await users.add(existing);
    identity.addAccount("uid-root", "root@example.com");
    const soporte = Role.create({ name: "Soporte" });
    await roles.add(soporte);
    await roles.setUserRoles(existing.publicId, [soporte.publicId]);

    const result = await createSuperAdmin.execute({ ...input, password: "" });

    expect(result).toMatchObject({ created: false, linked: false });
    const names = (await roles.findByUser(existing.publicId)).map((role) => role.name);
    expect(names).toEqual(["SUPER_ADMIN", "Soporte"]);
    expect(identity.accounts.size).toBe(1);
  });

  it("ejecutarlo dos veces no duplica nada", async () => {
    await createSuperAdmin.execute(input);
    const again = await createSuperAdmin.execute(input);

    expect(again.created).toBe(false);
    expect(users.byEmail.size).toBe(1);
    expect(identity.accounts.size).toBe(1);
    expect(await roles.findByUser(again.user.publicId)).toHaveLength(1);
  });

  it("rechaza una contraseña débil o un correo inválido sin crear nada", async () => {
    await expect(createSuperAdmin.execute({ ...input, password: "corta" })).rejects.toMatchObject({
      code: "WEAK_PASSWORD",
    });
    await expect(
      createSuperAdmin.execute({ ...input, email: "no-es-correo" }),
    ).rejects.toMatchObject({ code: "INVALID_EMAIL" });
    expect(users.byEmail.size).toBe(0);
    expect(identity.accounts.size).toBe(0);
  });

  it("si falla el guardado local borra la cuenta que acaba de crear", async () => {
    users.add = async () => {
      throw new Error("base caída");
    };

    await expect(createSuperAdmin.execute(input)).rejects.toThrow("base caída");

    expect(identity.deleted).toEqual(["fake-uid-1"]);
  });

  it("si falla el guardado local no borra una cuenta del proveedor que ya existía", async () => {
    identity.addAccount("uid-existente", "root@example.com");
    users.add = async () => {
      throw new Error("base caída");
    };

    await expect(createSuperAdmin.execute(input)).rejects.toThrow("base caída");

    expect(identity.deleted).toEqual([]);
    expect(identity.accounts.has("uid-existente")).toBe(true);
  });

  it("no concede el rol a una cuenta inactiva", async () => {
    const inactive = User.create({
      email: "root@example.com",
      firebaseUid: "uid-root",
      authProvider: "password",
      firstName: "Root",
      lastName: "Admin",
    }).deactivate();
    await users.add(inactive);

    const error = await createSuperAdmin.execute(input).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("ACCOUNT_INACTIVE");
    expect(await roles.findByUser(inactive.publicId)).toEqual([]);
  });

  it("falla con un mensaje claro si falta el rol de sistema (migraciones sin aplicar)", async () => {
    await roles.remove(SUPER_ADMIN_ID);

    await expect(createSuperAdmin.execute(input)).rejects.toThrow(/run the migrations/);
  });
});
