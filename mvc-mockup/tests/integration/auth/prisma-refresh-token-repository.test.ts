import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAuthService } from "../../../src/services/auth.service.ts";
import type { RefreshToken } from "../../../src/data/models/refresh-token.ts";
import { hashRefreshToken } from "../../../src/lib/security/refresh-token-hash.ts";
import { PrismaRefreshTokenRepository } from "../../../src/data/prisma-refresh-token.repository.ts";
import { User } from "../../../src/data/models/user.entity.ts";
import { PrismaUserRepository } from "../../../src/data/prisma-user.repository.ts";
import { startTestDatabase, type TestDatabase } from "../../helpers/postgres.ts";
import { FakeAccessTokenService } from "../../helpers/session-fakes.ts";
import { FakePasswordHasher } from "../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../helpers/role-fakes.ts";

import { registrationPolicy } from "../../helpers/settings-fakes.ts";
const T0 = new Date("2026-01-01T00:00:00Z");
const T1 = new Date("2026-01-01T00:01:00Z");
const T2 = new Date("2026-01-01T00:02:00Z");

describe("PrismaRefreshTokenRepository (Postgres real)", () => {
  let db: TestDatabase;
  let users: PrismaUserRepository;
  let tokens: PrismaRefreshTokenRepository;
  let user: User;

  beforeAll(async () => {
    db = await startTestDatabase();
    users = new PrismaUserRepository(db.prisma);
    tokens = new PrismaRefreshTokenRepository(db.prisma);
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.refreshToken.deleteMany();
    await db.prisma.user.deleteMany();
    user = User.create({
      email: "ana@example.com",
      passwordHash: "hash",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(user);
  });

  const newToken = (overrides: Partial<RefreshToken> = {}): RefreshToken => ({
    tokenHash: hashRefreshToken(randomUUID()),
    familyId: randomUUID(),
    userPublicId: user.publicId,
    expiresAt: new Date(T0.getTime() + 7 * 86_400_000),
    usedAt: null,
    revokedAt: null,
    createdAt: T0,
    ...overrides,
  });

  it("guarda un token y lo recupera con los mismos datos", async () => {
    const token = newToken();
    await tokens.add(token);
    expect(await tokens.findByHash(token.tokenHash)).toEqual(token);
  });

  it("devuelve null para un hash desconocido", async () => {
    expect(await tokens.findByHash(hashRefreshToken("no-existe"))).toBeNull();
  });

  it("no permite un token para un usuario inexistente", async () => {
    await expect(tokens.add(newToken({ userPublicId: randomUUID() }))).rejects.toThrow();
  });

  it("markUsed devuelve true la primera vez y false las siguientes", async () => {
    const token = newToken();
    await tokens.add(token);
    expect(await tokens.markUsed(token.tokenHash, T1)).toBe(true);
    expect(await tokens.markUsed(token.tokenHash, T2)).toBe(false);
    expect((await tokens.findByHash(token.tokenHash))?.usedAt).toEqual(T1);
  });

  it("markUsed devuelve false si el token está revocado", async () => {
    const token = newToken({ revokedAt: T1 });
    await tokens.add(token);
    expect(await tokens.markUsed(token.tokenHash, T2)).toBe(false);
  });

  it("con diez usos simultáneos del mismo token solo uno gana", async () => {
    const token = newToken();
    await tokens.add(token);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => tokens.markUsed(token.tokenHash, T1)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("revokeFamily revoca solo la familia indicada", async () => {
    const familyId = randomUUID();
    const a = newToken({ familyId });
    const b = newToken({ familyId });
    const other = newToken();
    await Promise.all([tokens.add(a), tokens.add(b), tokens.add(other)]);

    await tokens.revokeFamily(familyId, T1);

    expect((await tokens.findByHash(a.tokenHash))?.revokedAt).toEqual(T1);
    expect((await tokens.findByHash(b.tokenHash))?.revokedAt).toEqual(T1);
    expect((await tokens.findByHash(other.tokenHash))?.revokedAt).toBeNull();
  });

  it("revokeFamily no cambia la fecha de los tokens ya revocados", async () => {
    const token = newToken();
    await tokens.add(token);
    await tokens.revokeFamily(token.familyId, T1);
    await tokens.revokeFamily(token.familyId, T2);
    expect((await tokens.findByHash(token.tokenHash))?.revokedAt).toEqual(T1);
  });

  it("revokeAllForUser revoca todas las familias del usuario y ninguna de otros", async () => {
    const other = User.create({
      email: "luis@example.com",
      passwordHash: "hash",
      firstName: "Luis",
      lastName: "Pérez",
    });
    await users.add(other);
    await tokens.add(newToken({ tokenHash: "a", familyId: randomUUID() }));
    await tokens.add(newToken({ tokenHash: "b", familyId: randomUUID() }));
    await tokens.add(newToken({ tokenHash: "c", userPublicId: other.publicId }));

    await tokens.revokeAllForUser(user.publicId, T1);

    expect((await tokens.findByHash("a"))?.revokedAt).toEqual(T1);
    expect((await tokens.findByHash("b"))?.revokedAt).toEqual(T1);
    expect((await tokens.findByHash("c"))?.revokedAt).toBeNull();
  });

  it("al borrar al usuario se borran sus tokens", async () => {
    const token = newToken();
    await tokens.add(token);
    await db.prisma.user.delete({ where: { publicId: user.publicId } });
    expect(await tokens.findByHash(token.tokenHash)).toBeNull();
  });
});

describe("sesión completa con repositorios reales", () => {
  let db: TestDatabase;
  let users: PrismaUserRepository;
  let tokens: PrismaRefreshTokenRepository;
  let auth: ReturnType<typeof createAuthService>;
  let user: User;

  beforeAll(async () => {
    db = await startTestDatabase();
    users = new PrismaUserRepository(db.prisma);
    tokens = new PrismaRefreshTokenRepository(db.prisma);
    auth = createAuthService({
      users,
      roles: new InMemoryRoleRepository(),
      refreshTokens: tokens,
      hasher: new FakePasswordHasher(),
      accessTokens: new FakeAccessTokenService(),
      refreshTtlSeconds: 3600,
      registration: registrationPolicy(true).policy,
    });
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.refreshToken.deleteMany();
    await db.prisma.user.deleteMany();
    user = User.create({
      email: "ana@example.com",
      passwordHash: "hash",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(user);
  });

  it("rota y detecta la reutilización contra la base de datos", async () => {
    const first = await auth.issueSession(user.publicId);
    const second = await auth.refreshSession(first.refreshToken);
    expect(second.refreshToken).not.toBe(first.refreshToken);

    await expect(auth.refreshSession(first.refreshToken)).rejects.toMatchObject({
      code: "REFRESH_TOKEN_REUSED",
    });
    await expect(auth.refreshSession(second.refreshToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });

    const rows = await db.prisma.refreshToken.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("con dos renovaciones simultáneas solo una tiene éxito", async () => {
    const session = await auth.issueSession(user.publicId);
    const results = await Promise.allSettled([
      auth.refreshSession(session.refreshToken),
      auth.refreshSession(session.refreshToken),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: "REFRESH_TOKEN_REUSED" });
  });
});
