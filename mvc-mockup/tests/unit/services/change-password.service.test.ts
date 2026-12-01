import { beforeEach, describe, expect, it } from "vitest";
import { User } from "../../../src/data/models/user.entity.ts";
import { AppError } from "../../../src/lib/errors/app-error.ts";
import { JoseAccessTokenService } from "../../../src/lib/security/jose-access-token-service.ts";
import { createAuthService } from "../../../src/services/auth.service.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../helpers/role-fakes.ts";
import { InMemoryRefreshTokenRepository } from "../../helpers/session-fakes.ts";

import { registrationPolicy } from "../../helpers/settings-fakes.ts";
const CURRENT = "clave-actual-bastante-larga";
const NEW = "clave-nueva-bastante-larga";

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("no falló");
}

describe("authService.changePassword y tokens de acceso", () => {
  const clock = { now: new Date("2026-12-01T10:00:00Z") };
  const now = () => clock.now;
  let users: InMemoryUserRepository;
  let tokens: InMemoryRefreshTokenRepository;
  let hasher: FakePasswordHasher;
  let auth: ReturnType<typeof createAuthService>;
  let user: User;

  beforeEach(async () => {
    clock.now = new Date("2026-12-01T10:00:00Z");
    users = new InMemoryUserRepository();
    tokens = new InMemoryRefreshTokenRepository();
    hasher = new FakePasswordHasher();
    auth = createAuthService({
      users,
      roles: new InMemoryRoleRepository(users),
      refreshTokens: tokens,
      hasher,
      accessTokens: new JoseAccessTokenService({
        secret: "0123456789abcdef0123456789abcdef-test",
        issuer: "test",
        audience: "test-api",
        ttlSeconds: 3600,
        now,
      }),
      refreshTtlSeconds: 3600,
      registration: registrationPolicy(true).policy,
      now,
    });
    user = User.create({
      email: "ana@example.com",
      passwordHash: await hasher.hash(CURRENT),
      firstName: "Ana",
      lastName: "Gómez",
      mustChangePassword: true,
    });
    await users.add(user);
  });

  const change = (overrides: Partial<{ currentPassword: string; newPassword: string }> = {}) =>
    auth.changePassword({
      userPublicId: user.publicId,
      currentPassword: CURRENT,
      newPassword: NEW,
      ...overrides,
    });

  it("guarda el hash, quita la marca y anota passwordChangedAt", async () => {
    await change();

    const stored = await users.findByPublicId(user.publicId);
    expect(stored?.passwordHash).toBe(await hasher.hash(NEW));
    expect(stored?.mustChangePassword).toBe(false);
    expect(stored?.passwordChangedAt).toEqual(clock.now);
  });

  it("cierra todas las sesiones del usuario y deja intactas las de otros", async () => {
    const other = User.create({
      email: "luis@example.com",
      passwordHash: "hash",
      firstName: "Luis",
      lastName: "Pérez",
    });
    await users.add(other);
    await auth.issueSession(user.publicId);
    await auth.issueSession(user.publicId);
    await auth.issueSession(other.publicId);

    await change();

    const revoked = tokens.all().filter((item) => item.revokedAt !== null);
    expect(revoked.map((item) => item.userPublicId)).toEqual([user.publicId, user.publicId]);
  });

  it("contraseña actual incorrecta: 400 en el campo currentPassword, sin cambiar nada", async () => {
    const error = await failure(change({ currentPassword: "otra" }));

    expect(error.kind).toBe("validation");
    expect(error.code).toBe("INVALID_CURRENT_PASSWORD");
    expect(error.details).toEqual({
      issues: [{ field: "currentPassword", code: "INVALID_CURRENT_PASSWORD" }],
    });
    expect((await users.findByPublicId(user.publicId))?.passwordHash).toBe(user.passwordHash);
  });

  it("nueva igual a la actual: SAME_PASSWORD; débil: WEAK_PASSWORD (antes de comprobar la actual)", async () => {
    expect((await failure(change({ newPassword: CURRENT }))).code).toBe("SAME_PASSWORD");
    expect((await failure(change({ currentPassword: "otra", newPassword: "corta" }))).code).toBe(
      "WEAK_PASSWORD",
    );
  });

  it("un usuario que ya no existe es un 401", async () => {
    const error = await failure(
      auth.changePassword({
        userPublicId: "no-existe",
        currentPassword: CURRENT,
        newPassword: NEW,
      }),
    );

    expect(error.kind).toBe("unauthenticated");
  });

  it("los access tokens anteriores al cambio dejan de valer; el de la sesión nueva del cambio, no", async () => {
    const before = await auth.issueSession(user.publicId);
    expect((await auth.authenticateAccessToken(before.accessToken)).publicId).toBe(user.publicId);
    clock.now = new Date(clock.now.getTime() + 5000);

    await change();
    const fresh = await auth.issueSession(user.publicId);

    await expect(auth.authenticateAccessToken(before.accessToken)).rejects.toMatchObject({
      kind: "unauthenticated",
      code: "PASSWORD_CHANGED",
    });
    expect((await auth.authenticateAccessToken(fresh.accessToken)).publicId).toBe(user.publicId);
  });
});
