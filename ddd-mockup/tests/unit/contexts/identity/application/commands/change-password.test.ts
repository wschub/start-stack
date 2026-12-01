import { beforeEach, describe, expect, it } from "vitest";
import { ChangePassword } from "../../../../../../src/contexts/identity/application/commands/change-password.command.ts";
import { IssueSession } from "../../../../../../src/contexts/identity/application/commands/issue-session.command.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { AppError } from "../../../../../../src/shared/errors/app-error.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import {
  identityEventBus,
  RecordingPasswordResetNotifier,
} from "../../../../../helpers/password-reset-fakes.ts";
import {
  FakeAccessTokenService,
  InMemoryRefreshTokenRepository,
} from "../../../../../helpers/session-fakes.ts";

const CURRENT = "clave-actual-bastante-larga";
const NEW = "clave-nueva-bastante-larga";
const NOW = new Date("2026-12-01T10:00:00Z");

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("no falló");
}

describe("ChangePassword", () => {
  let users: InMemoryUserRepository;
  let refreshTokens: InMemoryRefreshTokenRepository;
  let hasher: FakePasswordHasher;
  let change: ChangePassword;
  let user: User;

  beforeEach(async () => {
    refreshTokens = new InMemoryRefreshTokenRepository();
    // Como en la app: guardar el usuario publica `user.password_changed` y su manejador revoca las sesiones.
    users = new InMemoryUserRepository(
      identityEventBus({ notifier: new RecordingPasswordResetNotifier(), refreshTokens }),
    );
    hasher = new FakePasswordHasher();
    change = new ChangePassword({ users, hasher, now: () => NOW });
    user = User.create({
      email: "ana@example.com",
      passwordHash: await hasher.hash(CURRENT),
      firstName: "Ana",
      lastName: "Gómez",
      mustChangePassword: true,
    });
    await users.add(user);
  });

  it("guarda el hash de la nueva contraseña y quita la marca de cambio obligatorio", async () => {
    await change.execute({
      userPublicId: user.publicId,
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    const stored = await users.findByPublicId(user.publicId);
    expect(stored?.passwordHash).toBe(await hasher.hash(NEW));
    expect(stored?.mustChangePassword).toBe(false);
    expect(stored?.passwordChangedAt).toEqual(NOW);
  });

  it("cierra todas las sesiones del usuario y deja intactas las de otros", async () => {
    const other = User.create({
      email: "luis@example.com",
      passwordHash: "hash",
      firstName: "Luis",
      lastName: "Pérez",
    });
    await users.add(other);
    const issue = new IssueSession({
      tokens: refreshTokens,
      accessTokens: new FakeAccessTokenService(),
      refreshTtlSeconds: 3600,
    });
    await issue.execute(user.publicId);
    await issue.execute(user.publicId);
    await issue.execute(other.publicId);

    await change.execute({
      userPublicId: user.publicId,
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    const revoked = refreshTokens.all().filter((item) => item.revokedAt !== null);
    expect(revoked.map((item) => item.userPublicId)).toEqual([user.publicId, user.publicId]);
  });

  it("el manejador de user.password_changed es SÍNCRONO: al volver el comando las sesiones ya están revocadas y una sesión emitida después no se revoca a sí misma", async () => {
    // Si el manejador se aplazara (cola, setTimeout, evento asíncrono), las dos comprobaciones fallarían:
    // la primera porque la revocación aún no habría ocurrido, la segunda porque llegaría tarde y se llevaría
    // por delante la sesión nueva que el controlador emite justo después del cambio.
    const issue = new IssueSession({
      tokens: refreshTokens,
      accessTokens: new FakeAccessTokenService(),
      refreshTtlSeconds: 3600,
    });
    await issue.execute(user.publicId);

    await change.execute({
      userPublicId: user.publicId,
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    const revokedNow = refreshTokens.all().filter((item) => item.revokedAt !== null);
    expect(revokedNow).toHaveLength(1); // sin esperar ni un instante
    await issue.execute(user.publicId); // la sesión nueva del cambio
    await new Promise((resolve) => setTimeout(resolve, 60));

    const rows = refreshTokens.all();
    expect(rows.filter((item) => item.revokedAt !== null)).toHaveLength(1);
    expect(rows.filter((item) => item.revokedAt === null)).toHaveLength(1);
  });

  it("rechaza la contraseña actual incorrecta (400, en el campo currentPassword) sin cambiar nada", async () => {
    const error = await failure(
      change.execute({ userPublicId: user.publicId, currentPassword: "otra", newPassword: NEW }),
    );

    expect(error.kind).toBe("validation");
    expect(error.code).toBe("INVALID_CURRENT_PASSWORD");
    expect(error.details).toEqual({
      issues: [{ field: "currentPassword", code: "INVALID_CURRENT_PASSWORD" }],
    });
    expect((await users.findByPublicId(user.publicId))?.passwordHash).toBe(user.passwordHash);
  });

  it("rechaza una contraseña nueva igual a la actual con SAME_PASSWORD", async () => {
    const error = await failure(
      change.execute({
        userPublicId: user.publicId,
        currentPassword: CURRENT,
        newPassword: CURRENT,
      }),
    );

    expect(error.code).toBe("SAME_PASSWORD");
    expect(error.details).toEqual({ issues: [{ field: "newPassword", code: "SAME_PASSWORD" }] });
  });

  it("rechaza una contraseña nueva débil con WEAK_PASSWORD antes de comprobar la actual", async () => {
    const error = await failure(
      change.execute({
        userPublicId: user.publicId,
        currentPassword: "otra",
        newPassword: "corta",
      }),
    );

    expect(error.code).toBe("WEAK_PASSWORD");
  });

  it("un usuario que ya no existe es un 401", async () => {
    const error = await failure(
      change.execute({ userPublicId: "no-existe", currentPassword: CURRENT, newPassword: NEW }),
    );

    expect(error.kind).toBe("unauthenticated");
  });
});
