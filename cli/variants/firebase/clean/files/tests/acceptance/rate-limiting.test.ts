import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/frameworks/express/app.ts";
import type { AuthRateLimits } from "../../src/frameworks/express/auth-rate-limits.ts";
import { createAuthRouter } from "../../src/frameworks/express/routes/auth.routes.ts";
import { CreateUserAsAdmin } from "../../src/use-cases/auth/create-user-as-admin.use-case.ts";
import { GetUserAccess } from "../../src/use-cases/auth/get-user-access.use-case.ts";
import { RegisterUser } from "../../src/use-cases/auth/register-user.use-case.ts";
import { SyncRoleClaims } from "../../src/use-cases/auth/sync-role-claims.ts";
import { VerifyIdentity } from "../../src/use-cases/auth/verify-identity.use-case.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { testAuthenticate, testAuthorize } from "../helpers/http-fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../helpers/session-fakes.ts";

const OPEN = { windowMs: 60_000, max: 1000 };
const profile = { firstName: "Ana", lastName: "Gómez" };

function build(limits: Partial<AuthRateLimits> = {}, trustProxy?: number) {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const identity = new FakeIdentityProvider();
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const claims = new SyncRoleClaims({ users, roles, identity, onError: () => undefined });
  const router = createAuthRouter({
    registerUser: new RegisterUser({ users, requireEmailVerified: false }),
    createUserAsAdmin: new CreateUserAsAdmin({ users, roles, identity, getUserAccess, claims }),
    getUserAccess,
    authenticate: testAuthenticate(users, identity),
    authorize: testAuthorize(registry, getUserAccess),
    verifyIdentity: new VerifyIdentity({ accessTokens: identity }),
    publicRegistration: true,
    rateLimits: { register: OPEN, createUser: OPEN, ...limits },
  });
  return { app: createApp({ routers: [router], trustProxy }), users, roles, identity };
}

type App = ReturnType<typeof build>["app"];

const register = (app: App, token: string, ip?: string) => {
  const req = request(app).post("/auth/register").set("Authorization", `Bearer ${token}`);
  return (ip ? req.set("X-Forwarded-For", ip) : req).send(profile);
};

describe("límite de registros por IP", () => {
  it("bloquea con 429 tras superar el límite, también los intentos con token inválido", async () => {
    const { app } = build({ register: { windowMs: 60_000, max: 3 } });
    for (let i = 0; i < 3; i += 1) expect((await register(app, "basura")).status).toBe(401);

    const blocked = await register(app, "basura");

    expect(blocked.status).toBe(429);
    expect(blocked.headers["content-type"]).toContain("application/problem+json");
    expect(blocked.body).toMatchObject({ status: 429, code: "TOO_MANY_REQUESTS" });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(blocked.headers["cache-control"]).toBe("no-store");
  });

  it("también cuenta los registros correctos", async () => {
    const { app, identity } = build({ register: { windowMs: 60_000, max: 2 } });
    const tokens = [1, 2, 3].map((i) => identity.addAccount(`uid-${i}`, `u${i}@example.com`));

    const statuses: number[] = [];
    for (const token of tokens) statuses.push((await register(app, token)).status);

    expect(statuses).toEqual([201, 201, 429]);
  });

  it("traduce el mensaje según Accept-Language", async () => {
    const { app } = build({ register: { windowMs: 60_000, max: 1 } });
    await register(app, "basura");

    const es = await register(app, "basura");
    const en = await request(app)
      .post("/auth/register")
      .set("Accept-Language", "en")
      .set("Authorization", "Bearer basura")
      .send(profile);

    expect(es.body.detail).toBe("Demasiados intentos. Inténtalo de nuevo más tarde.");
    expect(en.body.detail).toBe("Too many attempts. Please try again later.");
  });
});

describe("límite del alta de usuarios por IP", () => {
  it("bloquea con 429 el endpoint de superadministrador antes de mirar el token", async () => {
    const { app } = build({ createUser: { windowMs: 60_000, max: 2 } });
    const attempt = () => request(app).post("/auth/users").send({});

    expect([(await attempt()).status, (await attempt()).status, (await attempt()).status]).toEqual([
      401, 401, 429,
    ]);
  });
});

describe("identificación del cliente detrás de un proxy", () => {
  it("sin TRUST_PROXY, falsificar X-Forwarded-For no evade el límite", async () => {
    const { app } = build({ register: { windowMs: 60_000, max: 3 } });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      statuses.push((await register(app, "basura", `10.0.0.${i}`)).status);
    }

    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it("con TRUST_PROXY=1, cada IP real tiene su propio contador", async () => {
    const { app } = build({ register: { windowMs: 60_000, max: 2 } }, 1);

    expect((await register(app, "basura", "203.0.113.1")).status).toBe(401);
    expect((await register(app, "basura", "203.0.113.1")).status).toBe(401);
    expect((await register(app, "basura", "203.0.113.1")).status).toBe(429);
    expect((await register(app, "basura", "203.0.113.2")).status).toBe(401);
  });
});
