import { beforeEach, describe, expect, it } from "vitest";
import { createAuthService } from "../../../src/services/auth.service.ts";
import { Role } from "../../../src/data/models/role.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../helpers/role-fakes.ts";
import {
  FakeAccessTokenService,
  InMemoryRefreshTokenRepository,
} from "../../helpers/session-fakes.ts";
import { testSettings, type TestSettings } from "../../helpers/settings-fakes.ts";

const ROLE_KEY = "default_registration_role";
const registrationInput = {
  email: "nueva@example.com",
  password: "una-clave-bastante-larga",
  firstName: "Nora",
  lastName: "Nueva",
};

describe("RegistrationPolicy y rol por defecto al registrarse", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let ts: TestSettings;
  let register: {
    execute: (
      value: typeof registrationInput,
    ) => ReturnType<ReturnType<typeof createAuthService>["register"]>;
  };

  const rolesOf = async (email: string) => {
    const user = await users.findByEmail(email);
    return (await roles.findByUser(user?.publicId ?? "")).map((r) => r.name);
  };
  const makeRole = async (name: string, permissions: string[]) => {
    const role = Role.create({ name, permissions });
    await roles.add(role);
    return role;
  };

  beforeEach(() => {
    users = new InMemoryUserRepository();
    roles = new InMemoryRoleRepository(users);
    ts = testSettings({ roles, users });
    const auth = createAuthService({
      users,
      roles,
      refreshTokens: new InMemoryRefreshTokenRepository(),
      hasher: new FakePasswordHasher(),
      accessTokens: new FakeAccessTokenService(),
      refreshTtlSeconds: 3600,
      registration: ts.policy,
    });
    register = { execute: (value) => auth.register(value) };
  });

  it("isOpen sigue al ajuste: cerrado por defecto, abierto desde .env y cerrado al cambiarlo en la BD", async () => {
    expect(await ts.policy.isOpen()).toBe(false);
    const fromEnv = testSettings({ env: true });
    expect(await fromEnv.policy.isOpen()).toBe(true);
    await fromEnv.service.set("public_registration", false, null);
    expect(await fromEnv.policy.isOpen()).toBe(false);
  });

  it("sin rol por defecto, la cuenta nace sin roles", async () => {
    await register.execute(registrationInput);

    expect(await rolesOf("nueva@example.com")).toEqual([]);
    expect(ts.logger.warnings).toEqual([]);
  });

  it("con rol por defecto de solo lectura, la cuenta lo recibe", async () => {
    const role = await makeRole("Lector", ["users:read"]);
    await ts.service.set(ROLE_KEY, role.publicId, null);

    await register.execute(registrationInput);

    expect(await rolesOf("nueva@example.com")).toEqual(["Lector"]);
  });

  it("si el rol ya no existe, el registro continúa sin rol y se avisa", async () => {
    const role = await makeRole("Lector", ["users:read"]);
    await ts.service.set(ROLE_KEY, role.publicId, null);
    await roles.remove(role.publicId);

    const created = await register.execute(registrationInput);

    expect(created.email).toBe("nueva@example.com");
    expect(await rolesOf("nueva@example.com")).toEqual([]);
    const warning = ts.logger.warnings.at(-1);
    expect(warning?.context).toMatchObject({
      setting: ROLE_KEY,
      roleId: role.publicId,
      problem: "UNKNOWN_ROLE",
    });
  });

  it("si el rol se EDITÓ después y ya no es de solo lectura, no se asigna: sin rol y con aviso", async () => {
    const role = await makeRole("Lector", ["users:read"]);
    await ts.service.set(ROLE_KEY, role.publicId, null);
    await roles.update(role.update({ permissions: ["users:read", "users:update"] }));

    await register.execute(registrationInput);

    expect(await rolesOf("nueva@example.com")).toEqual([]);
    expect(ts.logger.warnings.at(-1)?.context).toMatchObject({ problem: "ROLE_NOT_READ_ONLY" });
  });

  it("un rol de sistema guardado (p. ej. por SQL) tampoco se asigna: es una escalada", async () => {
    const superAdmin = await roles.findByName("SUPER_ADMIN");
    await ts.repo.upsert(ROLE_KEY, superAdmin?.publicId, null);

    await register.execute(registrationInput);

    expect(await rolesOf("nueva@example.com")).toEqual([]);
    expect(ts.logger.warnings.at(-1)?.context).toMatchObject({
      problem: "SYSTEM_ROLE_NOT_ALLOWED",
    });
  });

  it("si asignar el rol falla, la cuenta queda creada sin rol y se avisa", async () => {
    const role = await makeRole("Lector", ["users:read"]);
    await ts.service.set(ROLE_KEY, role.publicId, null);
    roles.setUserRoles = async () => {
      throw new Error("db down");
    };

    const created = await register.execute(registrationInput);

    expect(created.email).toBe("nueva@example.com");
    expect(ts.logger.warnings.at(-1)?.message).toContain("could not assign");
  });

  it("la edición del rol se aplica al instante en el siguiente registro (el rol se lee de nuevo)", async () => {
    const role = await makeRole("Lector", ["users:read"]);
    await ts.service.set(ROLE_KEY, role.publicId, null);
    await register.execute(registrationInput);
    await roles.update(role.update({ permissions: ["roles:manage"] }));

    await register.execute({ ...registrationInput, email: "otra@example.com" });

    expect(await rolesOf("nueva@example.com")).toEqual(["Lector"]);
    expect(await rolesOf("otra@example.com")).toEqual([]);
  });
});
