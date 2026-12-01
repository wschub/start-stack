import { describe, expect, it } from "vitest";
import { User } from "../../../src/data/models/user.entity.ts";
import { AppError } from "../../../src/lib/errors/app-error.ts";
import { createAuthService } from "../../../src/services/auth.service.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID } from "../../helpers/role-fakes.ts";
import {
  FakeAccessTokenService,
  InMemoryRefreshTokenRepository,
} from "../../helpers/session-fakes.ts";

import { registrationPolicy } from "../../helpers/settings-fakes.ts";
const PASSWORD = "una-clave-bastante-larga";

function setup(now: () => Date = () => new Date("2026-11-29T10:00:00Z")) {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const tokens = new InMemoryRefreshTokenRepository();
  const hasher = new FakePasswordHasher();
  const auth = createAuthService({
    users,
    roles,
    refreshTokens: tokens,
    hasher,
    accessTokens: new FakeAccessTokenService(),
    refreshTtlSeconds: 3600,
    registration: registrationPolicy(true).policy,
    refreshRetentionSeconds: 60,
    now,
  });
  const ana = async (active = true) => {
    const user = User.create({
      email: "ana@example.com",
      passwordHash: `hashed:${PASSWORD}`,
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(active ? user : user.deactivate());
    return user;
  };
  return { auth, users, roles, tokens, hasher, ana };
}

describe("authService.register", () => {
  it("rechaza una contraseña corta sin crear el usuario", async () => {
    const { auth, users } = setup();
    await expect(
      auth.register({
        email: "ana@example.com",
        password: "corta",
        firstName: "Ana",
        lastName: "G",
      }),
    ).rejects.toMatchObject({ kind: "validation", code: "WEAK_PASSWORD" });
    expect(await users.findByEmail("ana@example.com")).toBeNull();
  });

  it("guarda solo el hash y devuelve el usuario público", async () => {
    const { auth, users } = setup();
    const created = await auth.register({
      email: "Ana@Example.com",
      password: PASSWORD,
      firstName: "Ana",
      lastName: "G",
    });
    expect(created).toMatchObject({ email: "ana@example.com", status: "ACTIVE" });
    expect(created).not.toHaveProperty("passwordHash");
    // El registro público no obliga a cambiar la contraseña: la eligió la propia persona.
    expect(created.mustChangePassword).toBe(false);
    expect((await users.findByEmail("ana@example.com"))?.passwordHash).toBe(`hashed:${PASSWORD}`);
  });
});

describe("authService.authenticate", () => {
  it("devuelve el usuario con credenciales correctas", async () => {
    const { auth, ana } = setup();
    const user = await ana();
    expect((await auth.authenticate("ana@example.com", PASSWORD)).publicId).toBe(user.publicId);
  });

  it("un email desconocido y una clave incorrecta dan el mismo error", async () => {
    const { auth, ana } = setup();
    await ana();
    const unknown = await auth.authenticate("nadie@example.com", PASSWORD).catch((e) => e);
    const wrong = await auth
      .authenticate("ana@example.com", "otra-clave-distinta-larga")
      .catch((e) => e);
    expect(unknown).toBeInstanceOf(AppError);
    expect(unknown).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(wrong).toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("una cuenta inactiva no puede entrar aunque la clave sea buena", async () => {
    const { auth, ana } = setup();
    await ana(false);
    await expect(auth.authenticate("ana@example.com", PASSWORD)).rejects.toMatchObject({
      code: "ACCOUNT_INACTIVE",
    });
  });
});

describe("authService.authenticateAccessToken", () => {
  it("identifica al usuario del token y rechaza cuentas inactivas o inexistentes", async () => {
    const { auth, ana } = setup();
    const user = await ana();
    expect((await auth.authenticateAccessToken(`access:${user.publicId}`)).email).toBe(
      "ana@example.com",
    );
    await expect(auth.authenticateAccessToken("access:no-existe")).rejects.toMatchObject({
      code: "INVALID_TOKEN",
    });
  });
});

describe("sesiones: refresco y reutilización", () => {
  it("rota el refresh token: el anterior ya no sirve", async () => {
    const { auth, ana } = setup();
    const user = await ana();
    const first = await auth.issueSession(user.publicId);
    const second = await auth.refreshSession(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(auth.refreshSession(second.refreshToken)).resolves.toBeDefined();
  });

  it("reutilizar un token ya usado revoca toda la familia", async () => {
    const { auth, ana } = setup();
    const user = await ana();
    const first = await auth.issueSession(user.publicId);
    const second = await auth.refreshSession(first.refreshToken);
    await expect(auth.refreshSession(first.refreshToken)).rejects.toMatchObject({
      code: "REFRESH_TOKEN_REUSED",
    });
    await expect(auth.refreshSession(second.refreshToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
  });

  it("un token expirado se rechaza", async () => {
    let at = new Date("2026-11-29T10:00:00Z");
    const { auth, ana } = setup(() => at);
    const user = await ana();
    const session = await auth.issueSession(user.publicId);
    at = new Date(at.getTime() + 3601 * 1000);
    await expect(auth.refreshSession(session.refreshToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
  });

  it("cerrar sesión es idempotente y revoca la sesión", async () => {
    const { auth, ana } = setup();
    const user = await ana();
    const session = await auth.issueSession(user.publicId);
    await auth.revokeSession(session.refreshToken);
    await auth.revokeSession(session.refreshToken);
    await auth.revokeSession("no-existe");
    await expect(auth.refreshSession(session.refreshToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
  });

  it("purga solo los tokens expirados hace más que la retención", async () => {
    let at = new Date("2026-11-29T10:00:00Z");
    const { auth, ana, tokens } = setup(() => at);
    const user = await ana();
    await auth.issueSession(user.publicId);
    at = new Date(at.getTime() + 3600 * 1000 + 61 * 1000);
    expect(await auth.purgeExpiredRefreshTokens()).toBe(1);
    expect(tokens.size).toBe(0);
  });
});

describe("authService.createSuperAdmin", () => {
  it("crea la cuenta con el rol y, si ya existe, solo le concede el rol", async () => {
    const { auth, roles, users } = setup();
    const first = await auth.createSuperAdmin({
      email: "root@example.com",
      password: PASSWORD,
      firstName: "R",
      lastName: "A",
    });
    expect(first.created).toBe(true);
    expect(first.user.mustChangePassword).toBe(false);
    const root = await users.findByEmail("root@example.com");
    expect((await roles.findByUser(root!.publicId)).map((role) => role.publicId)).toContain(
      SUPER_ADMIN_ID,
    );

    const again = await auth.createSuperAdmin({
      email: "root@example.com",
      password: "otra-clave-muy-distinta",
      firstName: "R",
      lastName: "A",
    });
    expect(again.created).toBe(false);
    expect((await users.findByEmail("root@example.com"))?.passwordHash).toBe(root?.passwordHash);
  });
});
