import { describe, expect, it } from "vitest";
import { User } from "../../../src/data/models/user.entity.ts";
import { createPasswordService } from "../../../src/services/password.service.ts";
import { createAuthService } from "../../../src/services/auth.service.ts";
import { hashResetToken } from "../../../src/lib/security/password-reset-secret.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../../helpers/fakes.ts";
import {
  InMemoryPasswordResetRepository,
  RecordingPasswordResetNotifier,
} from "../../helpers/password-reset-fakes.ts";
import { InMemoryRoleRepository } from "../../helpers/role-fakes.ts";
import {
  FakeAccessTokenService,
  InMemoryRefreshTokenRepository,
} from "../../helpers/session-fakes.ts";

import { registrationPolicy } from "../../helpers/settings-fakes.ts";
const NEW = "otra-clave-bastante-larga";
const T0 = new Date("2026-11-29T10:00:00Z");

function setup(at = { now: T0 }) {
  const users = new InMemoryUserRepository();
  const resets = new InMemoryPasswordResetRepository();
  const notifier = new RecordingPasswordResetNotifier();
  const tokens = new InMemoryRefreshTokenRepository();
  const hasher = new FakePasswordHasher();
  const now = () => at.now;
  const password = createPasswordService({
    users,
    resets,
    refreshTokens: tokens,
    hasher,
    notifier,
    linkTtlSeconds: 1800,
    codeTtlSeconds: 600,
    now,
  });
  const auth = createAuthService({
    users,
    roles: new InMemoryRoleRepository(users),
    refreshTokens: tokens,
    hasher,
    accessTokens: new FakeAccessTokenService(),
    refreshTtlSeconds: 3600,
    registration: registrationPolicy(true).policy,
    now,
  });
  const ana = async (active = true) => {
    const user = User.create({
      email: "ana@example.com",
      passwordHash: "hashed:vieja-clave-larga",
      firstName: "Ana",
      lastName: "G",
    });
    await users.add(active ? user : user.deactivate());
    return user;
  };
  return { password, auth, users, resets, notifier, tokens, ana, at };
}

describe("passwordService.requestReset", () => {
  it("no revela si el correo existe: no hace nada con uno desconocido", async () => {
    const { password, notifier, resets } = setup();
    await password.requestReset({ email: "nadie@example.com", method: "link" });
    expect(notifier.sent).toHaveLength(0);
    expect(resets.size).toBe(0);
  });

  it("una cuenta inactiva tampoco recibe nada", async () => {
    const { password, ana, notifier } = setup();
    await ana(false);
    await password.requestReset({ email: "ana@example.com", method: "link" });
    expect(notifier.sent).toHaveLength(0);
  });

  it("envía el enlace y deja solo guardado su hash", async () => {
    const { password, ana, notifier, resets } = setup();
    await ana();
    await password.requestReset({ email: "ana@example.com", method: "link" });
    const [message] = notifier.sent;
    expect(message?.method).toBe("link");
    expect(message?.expiresAt).toEqual(new Date(T0.getTime() + 1800 * 1000));
    expect(await resets.findBySecretHash(hashResetToken(message!.secret))).not.toBeNull();
    expect(JSON.stringify([...resets.all()])).not.toContain(message!.secret);
  });

  it("una petición nueva reemplaza a la anterior: solo hay una vigente", async () => {
    const { password, ana, resets } = setup();
    const user = await ana();
    await password.requestReset({ email: "ana@example.com", method: "code" });
    await password.requestReset({ email: "ana@example.com", method: "code" });
    expect(await resets.findForUser(user.publicId)).not.toBeNull();
    expect(resets.size).toBe(1);
  });
});

describe("passwordService.resetPassword", () => {
  it("una contraseña débil no gasta el enlace", async () => {
    const { password, ana, notifier } = setup();
    await ana();
    await password.requestReset({ email: "ana@example.com", method: "link" });
    const token = notifier.sent[0]!.secret;
    await expect(
      password.resetPassword({ method: "link", token, password: "corta" }),
    ).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
    await expect(
      password.resetPassword({ method: "link", token, password: NEW }),
    ).resolves.toBeUndefined();
  });

  it("el enlace sirve una sola vez", async () => {
    const { password, ana, notifier } = setup();
    await ana();
    await password.requestReset({ email: "ana@example.com", method: "link" });
    const token = notifier.sent[0]!.secret;
    await password.resetPassword({ method: "link", token, password: NEW });
    await expect(
      password.resetPassword({ method: "link", token, password: NEW }),
    ).rejects.toMatchObject({ code: "INVALID_RESET_TOKEN" });
  });

  it("un enlace caducado no sirve", async () => {
    const { password, ana, notifier, at } = setup();
    await ana();
    await password.requestReset({ email: "ana@example.com", method: "link" });
    at.now = new Date(T0.getTime() + 1801 * 1000);
    await expect(
      password.resetPassword({ method: "link", token: notifier.sent[0]!.secret, password: NEW }),
    ).rejects.toMatchObject({ code: "INVALID_RESET_TOKEN" });
  });

  it("el código se bloquea tras cinco intentos fallidos", async () => {
    const { password, ana, notifier } = setup();
    await ana();
    await password.requestReset({ email: "ana@example.com", method: "code" });
    const real = notifier.sent[0]!.secret;
    const wrong = real === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      await expect(
        password.resetPassword({
          method: "code",
          email: "ana@example.com",
          code: wrong,
          password: NEW,
        }),
      ).rejects.toMatchObject({ code: "INVALID_RESET_CODE" });
    }
    await expect(
      password.resetPassword({
        method: "code",
        email: "ana@example.com",
        code: real,
        password: NEW,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESET_CODE" });
  });

  it("al restablecer anota passwordChangedAt y quita la marca de cambio obligatorio", async () => {
    const { password, ana, users, notifier } = setup();
    const user = await ana();
    await users.update(User.restore({ ...user.toProps(), mustChangePassword: true }));
    await password.requestReset({ email: "ana@example.com", method: "link" });

    await password.resetPassword({
      method: "link",
      token: notifier.sent[0]!.secret,
      password: NEW,
    });

    const stored = await users.findByEmail("ana@example.com");
    expect(stored?.passwordChangedAt).toEqual(T0);
    expect(stored?.mustChangePassword).toBe(false);
  });

  it("al cambiar la contraseña se cierran todas las sesiones abiertas", async () => {
    const { password, auth, ana, notifier } = setup();
    const user = await ana();
    const session = await auth.issueSession(user.publicId);
    await password.requestReset({ email: "ana@example.com", method: "link" });
    await password.resetPassword({
      method: "link",
      token: notifier.sent[0]!.secret,
      password: NEW,
    });
    await expect(auth.refreshSession(session.refreshToken)).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    });
  });
});
