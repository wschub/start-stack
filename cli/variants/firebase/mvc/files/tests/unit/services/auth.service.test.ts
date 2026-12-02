import { beforeEach, describe, expect, it } from "vitest";
import { Role } from "../../../src/data/models/role.ts";
import { User } from "../../../src/data/models/user.entity.ts";
import type { VerifiedIdentity } from "../../../src/lib/identity/identity-provider.ts";
import { AppError } from "../../../src/lib/errors/app-error.ts";
import { createAuthService } from "../../../src/services/auth.service.ts";
import { createIdentitySync } from "../../../src/services/identity-sync.service.ts";
import { createRolesService } from "../../../src/services/roles.service.ts";
import { InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../helpers/session-fakes.ts";
import { registrationPolicy } from "../../helpers/settings-fakes.ts";

const identityOf = (overrides: Partial<VerifiedIdentity> = {}): VerifiedIdentity => ({
  uid: "uid-ana",
  email: "Ana@Example.com",
  emailVerified: false,
  provider: "password",
  name: null,
  ...overrides,
});
const profile = { firstName: "Ana", lastName: "Gómez" };

function setup(requireEmailVerified = false) {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const identity = new FakeIdentityProvider();
  const claimErrors: unknown[] = [];
  const sync = createIdentitySync({
    users,
    roles,
    identity,
    onError: (error) => claimErrors.push(error),
  });
  const rolesService = createRolesService({ roles, users, registry: testRegistry(), sync });
  const auth = createAuthService({
    users,
    roles,
    identity,
    sync,
    access: rolesService.getUserAccess,
    registration: registrationPolicy(true).policy,
    requireEmailVerified,
  });
  return { auth, users, roles, identity, claimErrors };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return `${error.kind}:${error.code}`;
    throw error;
  }
  return "sin error";
}

describe("authService.register", () => {
  it("crea el usuario local con el uid, el proveedor y el email del token, sin roles", async () => {
    const { auth, users } = setup();

    const result = await auth.register({ identity: identityOf(), profile });

    expect(result).toMatchObject({ email: "ana@example.com", status: "ACTIVE" });
    expect(JSON.stringify(result)).not.toMatch(/uid-ana|firebase|hash/i);
    expect(await users.findByFirebaseUid("uid-ana")).toMatchObject({ authProvider: "password" });
  });

  it("rechaza un token sin email, y un email sin verificar si se exige", async () => {
    expect(
      await codeOf(setup().auth.register({ identity: identityOf({ email: null }), profile })),
    ).toBe("validation:IDENTITY_WITHOUT_EMAIL");
    const strict = setup(true);
    expect(await codeOf(strict.auth.register({ identity: identityOf(), profile }))).toBe(
      "forbidden:EMAIL_NOT_VERIFIED",
    );
    await strict.auth.register({ identity: identityOf({ emailVerified: true }), profile });
    expect(strict.users.byEmail.size).toBe(1);
  });

  it("no enlaza cuentas solo: mismo email con otro uid, o mismo uid dos veces, es un 409", async () => {
    const { auth } = setup();
    await auth.register({ identity: identityOf(), profile });

    expect(await codeOf(auth.register({ identity: identityOf({ uid: "otro" }), profile }))).toBe(
      "conflict:EMAIL_ALREADY_EXISTS",
    );
    expect(
      await codeOf(auth.register({ identity: identityOf({ email: "otro@example.com" }), profile })),
    ).toBe("conflict:IDENTITY_ALREADY_REGISTERED");
  });
});

describe("authService.authenticateAccessToken", () => {
  it("identifica por uid; 401 si no existe, 403 si está inactivo", async () => {
    const { auth, users, identity } = setup();
    identity.addAccount("uid-ana", "ana@example.com");
    expect(await codeOf(auth.authenticateAccessToken("access:uid-ana"))).toBe(
      "unauthenticated:USER_NOT_REGISTERED",
    );
    const ana = User.create({
      email: "ana@example.com",
      firebaseUid: "uid-ana",
      authProvider: "password",
      ...profile,
    });
    await users.add(ana);
    expect((await auth.authenticateAccessToken("access:uid-ana")).publicId).toBe(ana.publicId);
    await users.update(ana.deactivate());
    expect(await codeOf(auth.authenticateAccessToken("access:uid-ana"))).toBe(
      "forbidden:ACCOUNT_INACTIVE",
    );
  });

  it.each([
    ["expired", "unauthenticated:TOKEN_EXPIRED"],
    ["malformed", "unauthenticated:MALFORMED_TOKEN"],
    ["basura", "unauthenticated:INVALID_TOKEN"],
  ])("un token %s es %s", async (token, expected) => {
    expect(await codeOf(setup().auth.verifyToken(token))).toBe(expected);
  });

  it("un fallo que no es del token (red, base de datos) no se convierte en 401", async () => {
    const { auth, identity, users } = setup();
    identity.verifyIdToken = async () => {
      throw new Error("sin red");
    };
    await expect(auth.verifyToken("x")).rejects.toThrow("sin red");

    identity.verifyIdToken = async (token) =>
      FakeIdentityProvider.prototype.verifyIdToken.call(identity, token);
    users.findByFirebaseUid = async () => {
      throw new Error("conexión perdida");
    };
    await expect(auth.authenticateAccessToken("access:uid-x")).rejects.toThrow("conexión perdida");
  });
});

describe("authService.createUserAsAdmin", () => {
  const input = { email: "Nuevo@Example.com", firstName: "Nuevo", lastName: "Usuario" };
  let ctx: ReturnType<typeof setup>;
  let actorId: string;
  let support: Role;

  beforeEach(async () => {
    ctx = setup();
    const actor = User.create({
      email: "root@example.com",
      firebaseUid: "uid-root",
      authProvider: "password",
      firstName: "Root",
      lastName: "Admin",
    });
    await ctx.users.add(actor);
    await ctx.roles.setUserRoles(actor.publicId, [SUPER_ADMIN_ID]);
    actorId = actor.publicId;
    support = Role.create({ name: "Soporte" });
    await ctx.roles.add(support);
  });

  it("crea la cuenta, el usuario local, asigna roles, escribe claims y devuelve el enlace", async () => {
    const result = await ctx.auth.createUserAsAdmin({
      ...input,
      actorPublicId: actorId,
      roleIds: [support.publicId],
    });

    expect(result.user).toMatchObject({ email: "nuevo@example.com" });
    expect(result.passwordResetLink).toContain("nuevo%40example.com");
    expect(JSON.stringify(result)).not.toContain("fake-uid-1");
    expect(ctx.identity.accounts.get("fake-uid-1")?.claims).toEqual({
      userId: result.user.publicId,
      roles: ["Soporte"],
    });
  });

  it("quien no es superadministrador crea el usuario, pero no se genera ni se devuelve el enlace", async () => {
    const manager = User.create({
      email: "gestor@example.com",
      firebaseUid: "uid-gestor",
      authProvider: "password",
      firstName: "Ges",
      lastName: "Tor",
    });
    await ctx.users.add(manager);
    let generated = 0;
    ctx.identity.generatePasswordResetLink = async () => {
      generated += 1;
      return "https://auth.example.test/reset";
    };

    const result = await ctx.auth.createUserAsAdmin({ ...input, actorPublicId: manager.publicId });

    expect(result.user.email).toBe("nuevo@example.com");
    expect(result).not.toHaveProperty("passwordResetLink");
    expect(generated).toBe(0);
    expect(await ctx.users.findByEmail("nuevo@example.com")).not.toBeNull();
  });

  it("rechaza roles desconocidos o SUPER_ADMIN sin serlo, sin tocar el proveedor", async () => {
    expect(
      await codeOf(
        ctx.auth.createUserAsAdmin({
          ...input,
          actorPublicId: actorId,
          roleIds: ["00000000-0000-4000-8000-00000000dead"],
        }),
      ),
    ).toBe("validation:UNKNOWN_ROLE");
    const plain = User.create({
      email: "plain@example.com",
      firebaseUid: "uid-plain",
      authProvider: "password",
      firstName: "P",
      lastName: "L",
    });
    await ctx.users.add(plain);
    expect(
      await codeOf(
        ctx.auth.createUserAsAdmin({
          ...input,
          actorPublicId: plain.publicId,
          roleIds: [SUPER_ADMIN_ID],
        }),
      ),
    ).toBe("forbidden:SUPER_ADMIN_REQUIRED");
    expect(ctx.identity.accounts.size).toBe(0);
  });

  it("email repetido: 409 con código estable según dónde exista", async () => {
    ctx.identity.addAccount("uid-viejo", "nuevo@example.com");
    expect(await codeOf(ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId }))).toBe(
      "conflict:IDENTITY_EMAIL_ALREADY_EXISTS",
    );
    ctx.identity.accounts.clear();
    await ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId });
    const before = ctx.identity.accounts.size;
    expect(await codeOf(ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId }))).toBe(
      "conflict:EMAIL_ALREADY_EXISTS",
    );
    expect(ctx.identity.accounts.size).toBe(before);
  });

  it("si falla el guardado en la base o el enlace, borra la cuenta del proveedor", async () => {
    ctx.users.add = async () => {
      throw new Error("base caída");
    };
    await expect(ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId })).rejects.toThrow(
      "base caída",
    );
    expect(ctx.identity.deleted).toEqual(["fake-uid-1"]);

    ctx.identity.deleteUser = async () => {
      throw new Error("proveedor caído");
    };
    await expect(ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId })).rejects.toThrow(
      "base caída",
    );
  });

  it("si fallan los claims el usuario queda creado y el fallo se registra", async () => {
    ctx.identity.failNext.setRoleClaims = new Error("sin red");

    const result = await ctx.auth.createUserAsAdmin({ ...input, actorPublicId: actorId });

    expect(result.passwordResetLink).toBeTruthy();
    expect(await ctx.users.findByEmail("nuevo@example.com")).not.toBeNull();
    expect(ctx.claimErrors).toHaveLength(1);
  });
});

describe("authService.createSuperAdmin", () => {
  const input = {
    email: "Root@Example.com",
    password: "una-clave-bastante-larga",
    firstName: "Root",
    lastName: "Admin",
  };

  it("crea la cuenta y el usuario local, concede SUPER_ADMIN y escribe los claims", async () => {
    const { auth, users, roles, identity } = setup();

    const result = await auth.createSuperAdmin(input);

    expect(result).toMatchObject({ created: true, linked: false });
    expect((await users.findByEmail("root@example.com"))?.firebaseUid).toBe("fake-uid-1");
    expect((await roles.findByUser(result.user.publicId)).map((role) => role.publicId)).toEqual([
      SUPER_ADMIN_ID,
    ]);
    expect(identity.accounts.get("fake-uid-1")?.claims?.roles).toEqual(["SUPER_ADMIN"]);
  });

  it("enlaza por email una cuenta que ya existe en el proveedor, sin crear otra", async () => {
    const { auth, users, identity } = setup();
    identity.addAccount("uid-existente", "root@example.com", "google.com");

    const result = await auth.createSuperAdmin(input);

    expect(result).toMatchObject({ created: true, linked: true });
    expect(await users.findByEmail("root@example.com")).toMatchObject({
      firebaseUid: "uid-existente",
      authProvider: "google.com",
    });
    expect(identity.accounts.size).toBe(1);
  });

  it("si el usuario local ya existe solo le concede el rol, conservando los demás; dos veces no duplica", async () => {
    const { auth, users, roles, identity } = setup();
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

    const result = await auth.createSuperAdmin({ ...input, password: "" });
    const again = await auth.createSuperAdmin({ ...input, password: "" });

    expect(result).toMatchObject({ created: false, linked: false });
    expect((await roles.findByUser(existing.publicId)).map((role) => role.name)).toEqual([
      "SUPER_ADMIN",
      "Soporte",
    ]);
    expect(again.created).toBe(false);
    expect(identity.accounts.size).toBe(1);
  });

  it("rechaza contraseña débil o correo inválido sin crear nada; no toca cuentas inactivas", async () => {
    const { auth, users, identity } = setup();
    expect(await codeOf(auth.createSuperAdmin({ ...input, password: "corta" }))).toBe(
      "validation:WEAK_PASSWORD",
    );
    expect(await codeOf(auth.createSuperAdmin({ ...input, email: "no-es-correo" }))).toBe(
      "validation:INVALID_EMAIL",
    );
    expect(identity.accounts.size).toBe(0);
    await users.add(
      User.create({
        email: "root@example.com",
        firebaseUid: "uid-root",
        authProvider: "password",
        firstName: "R",
        lastName: "A",
      }).deactivate(),
    );
    expect(await codeOf(auth.createSuperAdmin(input))).toBe("forbidden:ACCOUNT_INACTIVE");
  });

  it("si falla el guardado local borra solo la cuenta que acaba de crear", async () => {
    const created = setup();
    created.users.add = async () => {
      throw new Error("base caída");
    };
    await expect(created.auth.createSuperAdmin(input)).rejects.toThrow("base caída");
    expect(created.identity.deleted).toEqual(["fake-uid-1"]);

    const linked = setup();
    linked.identity.addAccount("uid-existente", "root@example.com");
    linked.users.add = async () => {
      throw new Error("base caída");
    };
    await expect(linked.auth.createSuperAdmin(input)).rejects.toThrow("base caída");
    expect(linked.identity.deleted).toEqual([]);
  });

  it("falla con un mensaje claro si falta el rol de sistema", async () => {
    const { auth, roles } = setup();
    await roles.remove(SUPER_ADMIN_ID);

    await expect(auth.createSuperAdmin(input)).rejects.toThrow(/run the migrations/);
  });
});
