import request from "supertest";
import { describe, expect, it } from "vitest";
import { Role } from "../../src/entities/role.ts";
import { User } from "../../src/entities/user.ts";
import type { UserRepository } from "../../src/use-cases/users/ports/user.repository.ts";
import { createApp } from "../../src/frameworks/express/app.ts";
import type { AuthRateLimits } from "../../src/frameworks/express/auth-rate-limits.ts";
import { createAuthRouter } from "../../src/frameworks/express/routes/auth.routes.ts";
import { GetUserAccess } from "../../src/use-cases/auth/get-user-access.use-case.ts";
import { RegisterUser } from "../../src/use-cases/auth/register-user.use-case.ts";
import { UpdateUserProfile } from "../../src/use-cases/users/update-user-profile.use-case.ts";
import { VerifyIdentity } from "../../src/use-cases/auth/verify-identity.use-case.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { testAuthenticate } from "../helpers/http-fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../helpers/role-fakes.ts";
import { registrationPolicy } from "../helpers/settings-fakes.ts";
import { FakeIdentityProvider } from "../helpers/session-fakes.ts";

const OPEN = { windowMs: 60_000, max: 1000 };

function build(
  options: {
    publicRegistration?: boolean;
    requireEmailVerified?: boolean;
    users?: InMemoryUserRepository;
    rateLimits?: Partial<AuthRateLimits>;
  } = {},
) {
  const users = options.users ?? new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const identity = new FakeIdentityProvider();
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const { policy } = registrationPolicy(options.publicRegistration ?? true);
  const router = createAuthRouter({
    updateUserProfile: new UpdateUserProfile({ users }),
    registerUser: new RegisterUser({
      users,
      policy,
      requireEmailVerified: options.requireEmailVerified ?? false,
    }),
    getUserAccess,
    authenticate: testAuthenticate(users, identity),
    verifyIdentity: new VerifyIdentity({ accessTokens: identity }),
    registrationPolicy: policy,
    rateLimits: { register: OPEN, ...options.rateLimits },
  });
  return { app: createApp({ routers: [router] }), users, roles, identity };
}

const profile = { firstName: "Ana", lastName: "Gómez" };

async function seedUser(
  { users, identity }: Pick<ReturnType<typeof build>, "users" | "identity">,
  options: { inactive?: boolean; email?: string } = {},
): Promise<{ user: User; auth: string }> {
  const email = options.email ?? "ana@example.com";
  const token = identity.addAccount(`uid-${email}`, email);
  const created = User.create({
    email,
    firebaseUid: `uid-${email}`,
    authProvider: "password",
    ...profile,
  });
  const user = options.inactive ? created.deactivate() : created;
  await users.add(user);
  return { user, auth: `Bearer ${token}` };
}

describe("POST /auth/register", () => {
  it("crea el usuario local con la identidad del token, sin roles y sin credenciales", async () => {
    const ctx = build();
    const token = ctx.identity.addAccount("uid-ana", "Ana@Example.com");

    const res = await request(ctx.app)
      .post("/auth/register")
      .set("Authorization", `Bearer ${token}`)
      .send(profile);

    expect(res.status).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.user).toMatchObject({
      email: "ana@example.com",
      firstName: "Ana",
      status: "ACTIVE",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/uid-ana|firebase|hash|password/i);
    expect((await ctx.users.findByFirebaseUid("uid-ana"))?.authProvider).toBe("password");
    expect(await ctx.roles.findByUser(res.body.user.publicId)).toEqual([]);
  });

  it("responde 401 sin token", async () => {
    const res = await request(build().app).post("/auth/register").send(profile);

    expect([res.status, res.body.code]).toEqual([401, "UNAUTHENTICATED"]);
  });

  it.each([
    ["expired", "TOKEN_EXPIRED"],
    ["malformed", "MALFORMED_TOKEN"],
    ["otra-cosa", "INVALID_TOKEN"],
  ])("responde 401 %s → %s", async (token, code) => {
    const res = await request(build().app)
      .post("/auth/register")
      .set("Authorization", `Bearer ${token}`)
      .send(profile);

    expect([res.status, res.body.code]).toEqual([401, code]);
  });

  it("rechaza campos que ya no existen (email, password, status) y no guarda nada", async () => {
    const ctx = build();
    const token = ctx.identity.addAccount("uid-ana", "ana@example.com");

    const res = await request(ctx.app)
      .post("/auth/register")
      .set("Authorization", `Bearer ${token}`)
      .send({ ...profile, email: "otro@example.com", password: "x", status: "INACTIVE" });

    expect(res.status).toBe(400);
    const fields = (res.body.errors as { field: string }[]).map((e) => e.field);
    expect(fields).toEqual(expect.arrayContaining(["email", "password", "status"]));
    expect(ctx.users.byEmail.size).toBe(0);
  });

  it("exige nombre y apellido", async () => {
    const ctx = build();
    const token = ctx.identity.addAccount("uid-ana", "ana@example.com");

    const res = await request(ctx.app)
      .post("/auth/register")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(400);
  });

  it("registrar dos veces responde 409 con mensaje traducido", async () => {
    const ctx = build();
    const token = ctx.identity.addAccount("uid-ana", "ana@example.com");
    const send = (language: string) =>
      request(ctx.app)
        .post("/auth/register")
        .set("Authorization", `Bearer ${token}`)
        .set("Accept-Language", language)
        .send(profile);
    await send("es");

    const es = await send("es");
    const en = await send("en");

    expect([es.status, es.body.code]).toEqual([409, "EMAIL_ALREADY_EXISTS"]);
    expect(es.body.detail).toBe("Ya existe una cuenta con ese correo electrónico.");
    expect(en.body.detail).toBe("An account with this email address already exists.");
  });

  it("con requireEmailVerified rechaza el token sin email verificado", async () => {
    const ctx = build({ requireEmailVerified: true });
    ctx.identity.verifyIdToken = async () => ({
      uid: "uid-ana",
      email: "ana@example.com",
      emailVerified: false,
      provider: "password",
      name: null,
    });

    const res = await request(ctx.app)
      .post("/auth/register")
      .set("Authorization", "Bearer access:uid-ana")
      .send(profile);

    expect([res.status, res.body.code]).toEqual([403, "EMAIL_NOT_VERIFIED"]);
  });

  it("responde 404 REGISTRATION_DISABLED cuando el registro no es público, pero /auth/me sigue funcionando", async () => {
    const ctx = build({ publicRegistration: false });
    const { auth } = await seedUser(ctx);

    const register = await request(ctx.app)
      .post("/auth/register")
      .set("Authorization", auth)
      .send(profile);
    const me = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect(register.status).toBe(404);
    expect(register.body.code).toBe("REGISTRATION_DISABLED");
    expect(me.status).toBe(200);
  });

  it("limita los intentos de registro por IP", async () => {
    const ctx = build({ rateLimits: { register: { windowMs: 60_000, max: 2 } } });

    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await request(ctx.app).post("/auth/register").send(profile)).status);
    }

    expect(statuses).toEqual([401, 401, 429]);
  });

  it("ya no existen login, refresh, logout ni recuperación de contraseña", async () => {
    const { app } = build();

    for (const path of ["/auth/login", "/auth/refresh", "/auth/logout", "/auth/password/forgot"]) {
      expect((await request(app).post(path).send({})).status).toBe(404);
    }
  });
});

describe("GET /auth/config", () => {
  it("es público y dice que la contraseña la gestiona Firebase: sin recuperar ni cambiar", async () => {
    const { app } = build();

    const res = await request(app).get("/auth/config");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      authProvider: "firebase",
      publicRegistration: true,
      passwordReset: false,
      passwordChange: false,
    });
  });

  it("refleja el ajuste public_registration=false (y entonces /auth/register responde 404)", async () => {
    const { app } = build({ publicRegistration: false });

    const config = await request(app).get("/auth/config");
    const register = await request(app).post("/auth/register").send({});

    expect(config.body.publicRegistration).toBe(false);
    expect(register.status).toBe(404);
  });

  it("no hay rutas de contraseña propias: /auth/login y /auth/password/* no existen", async () => {
    const { app } = build();

    for (const path of ["/auth/login", "/auth/password/change", "/auth/password/forgot"]) {
      expect((await request(app).post(path).send({})).status, path).toBe(404);
    }
  });
});

describe("GET /auth/me", () => {
  it("devuelve el usuario autenticado con un token válido", async () => {
    const ctx = build();
    const { user, auth } = await seedUser(ctx);

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.user.publicId).toBe(user.publicId);
    expect(JSON.stringify(res.body)).not.toMatch(/uid-|firebase|hash/i);
  });

  it("incluye roles y permisos vacíos para un usuario sin roles", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect([res.body.roles, res.body.permissions]).toEqual([[], []]);
  });

  it("incluye los nombres de sus roles y la unión de sus permisos, tomados de la base", async () => {
    const ctx = build();
    const { user, auth } = await seedUser(ctx);
    const role = Role.create({ name: "Soporte", permissions: ["users:read"] });
    await ctx.roles.add(role);
    await ctx.roles.setUserRoles(user.publicId, [role.publicId, SUPER_ADMIN_ID]);

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect(res.body.roles).toEqual(["SUPER_ADMIN", "Soporte"]);
    expect(res.body.permissions).toEqual([
      "roles:read",
      "roles:manage",
      "roles:assign",
      "users:read",
      "users:update",
      "users:manage",
      "settings:read",
      "settings:manage",
    ]);
  });

  it("responde 401 UNAUTHENTICATED sin cabecera o con otro esquema", async () => {
    const { app } = build();

    const none = await request(app).get("/auth/me");
    const basic = await request(app).get("/auth/me").set("Authorization", "Basic abc");

    expect([none.status, none.body.code]).toEqual([401, "UNAUTHENTICATED"]);
    expect([basic.status, basic.body.code]).toEqual([401, "UNAUTHENTICATED"]);
  });

  it.each([
    ["expired", "TOKEN_EXPIRED"],
    ["malformed", "MALFORMED_TOKEN"],
    ["basura", "INVALID_TOKEN"],
  ])("responde 401 con un token %s (%s)", async (token, code) => {
    const res = await request(build().app).get("/auth/me").set("Authorization", `Bearer ${token}`);

    expect([res.status, res.body.code]).toEqual([401, code]);
  });

  it("responde 401 USER_NOT_REGISTERED si el token es válido pero no hay usuario local", async () => {
    const ctx = build();
    const token = ctx.identity.addAccount("uid-nuevo", "nuevo@example.com");

    const res = await request(ctx.app).get("/auth/me").set("Authorization", `Bearer ${token}`);

    expect([res.status, res.body.code]).toEqual([401, "USER_NOT_REGISTERED"]);
  });

  it("responde 403 ACCOUNT_INACTIVE si el usuario está desactivado", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx, { inactive: true });

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect([res.status, res.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
  });

  it("un fallo de la base responde 500, nunca 401", async () => {
    const users = new InMemoryUserRepository();
    const ctx = build({ users });
    const { auth } = await seedUser(ctx);
    (users as UserRepository).findByFirebaseUid = async () => {
      throw new Error("conexión perdida");
    };

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect(res.status).toBe(500);
    expect(res.body.code).toBe("INTERNAL_ERROR");
  });

  it("un fallo del proveedor al verificar (no del token) responde 500, nunca 401", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);
    ctx.identity.verifyIdToken = async () => {
      throw new Error("sin red");
    };

    const res = await request(ctx.app).get("/auth/me").set("Authorization", auth);

    expect(res.status).toBe(500);
  });
});

describe("PATCH /auth/me", () => {
  async function signedIn(inactive = false) {
    const ctx = build();
    const { user, auth } = await seedUser(ctx, { inactive });
    return { ...ctx, user, auth };
  }

  it("edita el perfil de quien hace la petición y devuelve el usuario", async () => {
    const { app, auth, user, users } = await signedIn();

    const res = await request(app)
      .patch("/auth/me")
      .set("Authorization", auth)
      .send({ firstName: "Anita", countryDefault: "co", locale: "en" });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      publicId: user.publicId,
      email: "ana@example.com",
      firstName: "Anita",
      countryDefault: "CO",
      locale: "en",
    });
    expect((await users.findByPublicId(user.publicId))?.firstName).toBe("Anita");
    expect(JSON.stringify(res.body)).not.toMatch(/hash/i);
  });

  it("responde 401 sin token y 403 si la cuenta está inactiva", async () => {
    const anonymous = await request(build().app).patch("/auth/me").send({ firstName: "X" });
    const { app, auth } = await signedIn(true);

    const inactive = await request(app)
      .patch("/auth/me")
      .set("Authorization", auth)
      .send({ firstName: "X" });

    expect(anonymous.status).toBe(401);
    expect([inactive.status, inactive.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
  });

  it.each([
    [{ email: "otro@example.com" }],
    [{ status: "INACTIVE" }],
    [{ password: "una-clave-bastante-larga" }],
    [{ publicId: "x" }],
    [{}],
  ])("rechaza %j con 400 y no cambia nada", async (payload) => {
    const { app, auth, user, users } = await signedIn();

    const res = await request(app).patch("/auth/me").set("Authorization", auth).send(payload);

    expect([res.status, res.body.code]).toEqual([400, "VALIDATION_ERROR"]);
    expect((await users.findByPublicId(user.publicId))?.firstName).toBe("Ana");
  });

  it("un valor inválido da su código", async () => {
    const { app, auth } = await signedIn();

    const res = await request(app)
      .patch("/auth/me")
      .set("Authorization", auth)
      .send({ locale: "fr" });

    expect([res.status, res.body.code]).toEqual([400, "INVALID_LOCALE"]);
  });
});
