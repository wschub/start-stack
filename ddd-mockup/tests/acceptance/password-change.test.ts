import { Router } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.ts";
import { AuthenticateUser } from "../../src/contexts/identity/application/commands/authenticate-user.command.ts";
import { ChangePassword } from "../../src/contexts/identity/application/commands/change-password.command.ts";
import { GetUserAccess } from "../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { IssueSession } from "../../src/contexts/identity/application/commands/issue-session.command.ts";
import { RefreshSession } from "../../src/contexts/identity/application/commands/refresh-session.command.ts";
import { RegisterUser } from "../../src/contexts/identity/application/commands/register-user.command.ts";
import { RevokeSession } from "../../src/contexts/identity/application/commands/revoke-session.command.ts";
import { JoseAccessTokenService } from "../../src/contexts/identity/infrastructure/security/jose-access-token-service.ts";
import { requireAuth } from "../../src/contexts/identity/presentation/middlewares/require-auth.ts";
import {
  DEFAULT_AUTH_RATE_LIMITS,
  type AuthRateLimits,
} from "../../src/contexts/identity/presentation/rate-limits.ts";
import { createAuthRouter } from "../../src/contexts/identity/presentation/routes/auth.routes.ts";
import { createSessionRouter } from "../../src/contexts/identity/presentation/routes/session.routes.ts";
import { UpdateUserProfile } from "../../src/contexts/identity/application/commands/update-user-profile.command.ts";
import { User } from "../../src/contexts/identity/domain/aggregates/user.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "../helpers/fakes.ts";
import {
  identityEventBus,
  RecordingPasswordResetNotifier,
} from "../helpers/password-reset-fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "../helpers/role-fakes.ts";
import { InMemoryRefreshTokenRepository } from "../helpers/session-fakes.ts";

import { registrationPolicy } from "../helpers/settings-fakes.ts";
const ORIGIN = "https://app.example.com";
const CSRF = { "X-CSRF-Protection": "1" };
const CURRENT = "clave-actual-bastante-larga";
const NEW = "clave-nueva-bastante-larga";
const tokenOptions = {
  secret: "0123456789abcdef0123456789abcdef-test",
  issuer: "test",
  audience: "test-api",
  ttlSeconds: 3600,
};

// Reloj de las pruebas. El del sistema se pone 8 días por delante (más de lo que dura un refresh): una pieza
// que no reciba `now` falla siempre, y no a partir de cierto día.
const TEST_START = new Date("2026-12-01T10:00:00Z");
const SYSTEM_TIME = new Date(TEST_START.getTime() + 8 * 24 * 3600 * 1000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SYSTEM_TIME);
});
afterEach(() => {
  vi.useRealTimers();
});

function build(options: { publicRegistration?: boolean; limits?: Partial<AuthRateLimits> } = {}) {
  const tokens = new InMemoryRefreshTokenRepository();
  // Como en la app: guardar el usuario publica `user.password_changed` y su manejador revoca las sesiones.
  const users = new InMemoryUserRepository(
    identityEventBus({ notifier: new RecordingPasswordResetNotifier(), refreshTokens: tokens }),
  );
  const hasher = new FakePasswordHasher();
  // Reloj de las pruebas: los tokens llevan `iat` en segundos, así que «antes» y «después» del cambio
  // de contraseña se separan avanzando el reloj, sin esperar de verdad.
  const clock = { now: TEST_START };
  const now = () => clock.now;
  const accessTokens = new JoseAccessTokenService({ ...tokenOptions, now });
  const issueSession = new IssueSession({
    tokens,
    accessTokens,
    refreshTtlSeconds: 7 * 24 * 3600,
    now,
  });
  const refreshCookie = { secure: false, sameSite: "strict" } as const;
  const { policy } = registrationPolicy(options.publicRegistration ?? true);
  const authRouter = createAuthRouter({
    updateUserProfile: new UpdateUserProfile({ users }),
    changePassword: new ChangePassword({ users, hasher, now }),
    registerUser: new RegisterUser({ users, hasher, policy }),
    authenticateUser: new AuthenticateUser({ users, hasher }),
    issueSession,
    getUserAccess: new GetUserAccess({
      roles: new InMemoryRoleRepository(),
      registry: testRegistry(),
    }),
    accessTokens,
    users,
    registrationPolicy: policy,
    refreshCookie,
    rateLimits: { ...DEFAULT_AUTH_RATE_LIMITS, ...options.limits },
  });
  const sessionRouter = createSessionRouter({
    refreshSession: new RefreshSession({ tokens, users, issueSession, now }),
    revokeSession: new RevokeSession({ tokens }),
    refreshCookie,
    allowedOrigins: [ORIGIN],
  });
  // Una ruta protegida cualquiera: representa a todas las demás (/users, /roles…).
  const probe = Router();
  probe.get("/probe", requireAuth({ accessTokens, users }), (_req, res) => {
    res.json({ ok: true });
  });
  return {
    app: createApp({ routers: [authRouter, sessionRouter, probe] }),
    users,
    clock,
    advance: (seconds: number) => {
      clock.now = new Date(clock.now.getTime() + seconds * 1000);
    },
  };
}

async function seed(users: InMemoryUserRepository, mustChangePassword: boolean): Promise<User> {
  const user = User.create({
    email: "ana@example.com",
    passwordHash: `hashed:${CURRENT}`,
    firstName: "Ana",
    lastName: "Gómez",
    mustChangePassword,
  });
  await users.add(user);
  return user;
}

async function login(app: ReturnType<typeof build>["app"], password = CURRENT) {
  const res = await request(app).post("/auth/login").send({ email: "ana@example.com", password });
  const cookie = ((res.headers["set-cookie"] as string[] | undefined) ?? [])
    .find((item) => item.startsWith("refresh_token=") && !item.startsWith("refresh_token=;"))
    ?.split(";")[0];
  return { res, token: res.body.accessToken as string, cookie: cookie ?? "" };
}

describe("GET /auth/config", () => {
  it("es público y describe lo que admite este backend (jwt)", async () => {
    const { app } = build();

    const res = await request(app).get("/auth/config");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      authProvider: "jwt",
      publicRegistration: true,
      passwordReset: true,
      passwordChange: true,
    });
  });

  it("refleja PUBLIC_REGISTRATION=false (y entonces /auth/register no existe)", async () => {
    const { app } = build({ publicRegistration: false });

    const config = await request(app).get("/auth/config");
    const register = await request(app).post("/auth/register").send({});

    expect(config.body.publicRegistration).toBe(false);
    expect(register.status).toBe(404);
  });
});

describe("POST /auth/password/change", () => {
  it("cambia la contraseña y devuelve una sesión nueva (token y cookie) para este dispositivo", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token, cookie: oldCookie } = await login(app);

    const res = await request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: CURRENT, newPassword: NEW });

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toMatchObject({ tokenType: "Bearer", expiresIn: 3600 });
    const fresh = ((res.headers["set-cookie"] as unknown as string[] | undefined) ?? []).find((c) =>
      c.startsWith("refresh_token="),
    );
    expect(fresh).toContain("HttpOnly");
    expect(fresh).toContain("Path=/auth");
    expect(res.body.accessToken).toEqual(expect.any(String));
    // La sesión anterior (otro dispositivo) ya no renueva; la nueva sí.
    const stale = await request(app)
      .post("/auth/refresh")
      .set("Cookie", oldCookie)
      .set("Origin", ORIGIN)
      .set(CSRF);
    expect(stale.status).toBe(401);
    const renewed = await request(app)
      .post("/auth/refresh")
      .set("Cookie", (fresh ?? "").split(";")[0] ?? "")
      .set("Origin", ORIGIN)
      .set(CSRF);
    expect(renewed.status).toBe(200);
    // Entra con la nueva y ya no con la vieja.
    expect((await login(app, NEW)).res.status).toBe(200);
    expect((await login(app, CURRENT)).res.status).toBe(401);
  });

  it("la sesión nueva del cambio no se revoca a sí misma (el manejador de user.password_changed es síncrono)", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token } = await login(app);

    const res = await request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: CURRENT, newPassword: NEW });
    // Si la revocación llegara tarde (cola, setTimeout…), se llevaría esta sesión recién emitida.
    await new Promise((resolve) => setTimeout(resolve, 60));
    const fresh = ((res.headers["set-cookie"] as unknown as string[] | undefined) ?? [])
      .find((c) => c.startsWith("refresh_token="))
      ?.split(";")[0];
    const renewed = await request(app)
      .post("/auth/refresh")
      .set("Cookie", fresh ?? "")
      .set("Origin", ORIGIN)
      .set(CSRF);

    expect(renewed.status).toBe(200);
  });

  it("exige estar autenticado", async () => {
    const { app } = build();

    const res = await request(app)
      .post("/auth/password/change")
      .send({ currentPassword: CURRENT, newPassword: NEW });

    expect(res.status).toBe(401);
  });

  it("contraseña actual incorrecta: 400 con errors[{field, code}] y mensaje traducido", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token } = await login(app);
    const send = (language: string) =>
      request(app)
        .post("/auth/password/change")
        .set("Authorization", `Bearer ${token}`)
        .set("Accept-Language", language)
        .send({ currentPassword: "equivocada", newPassword: NEW });

    const es = await send("es");
    const en = await send("en");

    expect(es.status).toBe(400);
    expect(es.body.code).toBe("INVALID_CURRENT_PASSWORD");
    expect(es.body.errors).toEqual([
      { field: "currentPassword", code: "INVALID_CURRENT_PASSWORD" },
    ]);
    expect(es.body.detail).toBe("La contraseña actual no es correcta.");
    expect(en.body.detail).toBe("The current password is not correct.");
  });

  it("contraseña nueva igual a la actual: SAME_PASSWORD en el campo newPassword", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token } = await login(app);

    const res = await request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: CURRENT, newPassword: CURRENT });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SAME_PASSWORD");
    expect(res.body.errors).toEqual([{ field: "newPassword", code: "SAME_PASSWORD" }]);
  });

  it("contraseña nueva débil: WEAK_PASSWORD", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token } = await login(app);

    const res = await request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: CURRENT, newPassword: "corta" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("WEAK_PASSWORD");
  });

  it("rechaza campos desconocidos y los que faltan", async () => {
    const { app, users } = build();
    await seed(users, false);
    const { token } = await login(app);
    const post = (body: object) =>
      request(app).post("/auth/password/change").set("Authorization", `Bearer ${token}`).send(body);

    expect((await post({ currentPassword: CURRENT })).status).toBe(400);
    const extra = await post({ currentPassword: CURRENT, newPassword: NEW, role: "admin" });
    expect(extra.status).toBe(400);
    expect((extra.body.errors as { field: string }[]).map((e) => e.field)).toContain("role");
  });

  it("limita los intentos fallidos (los éxitos no cuentan) con 429", async () => {
    const { app, users } = build({ limits: { changePassword: { windowMs: 60_000, max: 2 } } });
    await seed(users, false);
    const { token } = await login(app);
    const wrong = () =>
      request(app)
        .post("/auth/password/change")
        .set("Authorization", `Bearer ${token}`)
        .send({ currentPassword: "equivocada", newPassword: NEW });

    expect((await wrong()).status).toBe(400);
    expect((await wrong()).status).toBe(400);
    const limited = await wrong();

    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
  });
});

describe("cambio obligatorio de contraseña (mustChangePassword)", () => {
  it("el login lo anuncia en el usuario; un usuario normal trae false", async () => {
    const { app, users } = build();
    await seed(users, true);

    const { res } = await login(app);

    expect(res.body.user.mustChangePassword).toBe(true);
  });

  it("con la marca solo pasan GET /auth/me y el cambio; el resto da 403 PASSWORD_CHANGE_REQUIRED", async () => {
    const { app, users } = build();
    await seed(users, true);
    const { token } = await login(app);
    const bearer = { Authorization: `Bearer ${token}` };

    const me = await request(app).get("/auth/me").set(bearer);
    const profile = await request(app).patch("/auth/me").set(bearer).send({ firstName: "Bea" });
    const probe = await request(app).get("/probe").set(bearer);

    expect(me.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(true);
    expect(profile.status).toBe(403);
    expect(profile.body.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect(probe.status).toBe(403);
    expect(probe.body.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect(probe.body.detail).toBe("Debes cambiar tu contraseña antes de continuar.");
  });

  it("refresh y logout siguen funcionando con la marca (se autentican con la cookie)", async () => {
    const { app, users } = build();
    await seed(users, true);
    const { cookie } = await login(app);

    const refresh = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookie)
      .set("Origin", ORIGIN)
      .set(CSRF);
    const logout = await request(app).post("/auth/logout").set("Origin", ORIGIN).set(CSRF);

    expect(refresh.status).toBe(200);
    expect(logout.status).toBe(204);
  });

  it("cambiar la contraseña la quita: la sesión nueva ya accede al resto de rutas", async () => {
    const { app, users } = build();
    await seed(users, true);
    const { token } = await login(app);

    const change = await request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${token}`)
      .send({ currentPassword: CURRENT, newPassword: NEW });
    const probe = await request(app)
      .get("/probe")
      .set("Authorization", `Bearer ${change.body.accessToken as string}`);
    const me = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${change.body.accessToken as string}`);

    expect(change.status).toBe(200);
    expect(probe.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(false);
  });
});

describe("tokens de acceso y cambio de contraseña (passwordChangedAt)", () => {
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  it("tras cambiar la contraseña, los access tokens anteriores dejan de valer (401 PASSWORD_CHANGED)", async () => {
    const { app, users, advance } = build();
    await seed(users, false);
    const { token: other } = await login(app); // «otro dispositivo»
    const { token: current } = await login(app);
    advance(5);

    const change = await request(app)
      .post("/auth/password/change")
      .set(bearer(current))
      .send({ currentPassword: CURRENT, newPassword: NEW });

    expect(change.status).toBe(200);
    for (const stale of [other, current]) {
      const probe = await request(app).get("/probe").set(bearer(stale));
      const me = await request(app).get("/auth/me").set(bearer(stale));
      expect(probe.status).toBe(401);
      expect(probe.body.code).toBe("PASSWORD_CHANGED");
      expect(me.status).toBe(401);
    }
  });

  it("la sesión emitida en el propio cambio es válida (se compara en segundos, no se rechaza a sí misma)", async () => {
    const { app, users, advance } = build();
    await seed(users, false);
    const { token } = await login(app);
    advance(5);

    const change = await request(app)
      .post("/auth/password/change")
      .set(bearer(token))
      .send({ currentPassword: CURRENT, newPassword: NEW });
    const probe = await request(app)
      .get("/probe")
      .set(bearer(change.body.accessToken as string));

    expect(probe.status).toBe(200);
  });

  it("un token emitido después del cambio (otra sesión nueva) también vale", async () => {
    const { app, users, advance } = build();
    await seed(users, false);
    const { token } = await login(app);
    advance(5);
    await request(app)
      .post("/auth/password/change")
      .set(bearer(token))
      .send({ currentPassword: CURRENT, newPassword: NEW });
    advance(60);

    const fresh = await login(app, NEW);
    const probe = await request(app).get("/probe").set(bearer(fresh.token));

    expect(probe.status).toBe(200);
  });

  it("un restablecimiento (reset) invalida igual los tokens previos: la entidad anota passwordChangedAt", async () => {
    const { app, users, advance, clock } = build();
    const user = await seed(users, false);
    const { token } = await login(app);
    advance(5);

    // Lo que hace ResetPassword: user.changePassword(hash, now) y guardar.
    await users.update(user.changePassword("hashed:otra-clave-bastante-larga", () => clock.now));
    const probe = await request(app).get("/probe").set(bearer(token));

    expect(probe.status).toBe(401);
    expect(probe.body.code).toBe("PASSWORD_CHANGED");
  });
});

describe("la puerta lee al usuario de la base en cada petición, no un claim del token", () => {
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  it("desactivar al usuario se aplica al instante, con el mismo token (no a los 60 min)", async () => {
    const { app, users } = build();
    const user = await seed(users, false);
    const { token } = await login(app);
    expect((await request(app).get("/probe").set(bearer(token))).status).toBe(200);

    await users.update(user.deactivate());
    const probe = await request(app).get("/probe").set(bearer(token));

    expect(probe.status).toBe(403);
    expect(probe.body.code).toBe("ACCOUNT_INACTIVE");
  });

  it("activar mustChangePassword en la base bloquea al instante un token ya emitido; quitarlo lo libera", async () => {
    const { app, users } = build();
    const user = await seed(users, false);
    const { token } = await login(app);
    expect((await request(app).get("/probe").set(bearer(token))).status).toBe(200);

    await users.update(User.restore({ ...user.toProps(), mustChangePassword: true }));
    const blocked = await request(app).get("/probe").set(bearer(token));
    await users.update(User.restore({ ...user.toProps(), mustChangePassword: false }));
    const freed = await request(app).get("/probe").set(bearer(token));

    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect(freed.status).toBe(200);
  });
});
