import { generateKeyPairSync, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import { Agent } from "node:https";
import { type AddressInfo, connect } from "node:net";
import { type App, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import pino, { type Logger } from "pino";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { User } from "../../src/entities/user.ts";
import { createApp } from "../../src/frameworks/express/app.ts";
import { requireAuth } from "../../src/frameworks/express/middlewares/require-auth.ts";
import type { RateLimitRule } from "../../src/frameworks/express/rate-limit.ts";
import { createAuthRouter } from "../../src/frameworks/express/routes/auth.routes.ts";
import { createSessionRouter } from "../../src/frameworks/express/routes/session.routes.ts";
import { CreateSession } from "../../src/use-cases/auth/create-session.use-case.ts";
import { EndAllSessions } from "../../src/use-cases/auth/end-all-sessions.use-case.ts";
import { GetUserAccess } from "../../src/use-cases/auth/get-user-access.use-case.ts";
import { IdentifySession } from "../../src/use-cases/auth/identify-session.use-case.ts";
import { IdentifyUser } from "../../src/use-cases/auth/identify-user.use-case.ts";
import { RegisterUser } from "../../src/use-cases/auth/register-user.use-case.ts";
import { VerifyIdentity } from "../../src/use-cases/auth/verify-identity.use-case.ts";
import { UpdateUserProfile } from "../../src/use-cases/users/update-user-profile.use-case.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "../helpers/role-fakes.ts";
import { FirebaseIdentityProvider } from "../../src/frameworks/identity/firebase-identity-provider.ts";
import { FakeIdentityProvider } from "../helpers/session-fakes.ts";
import { registrationPolicy } from "../helpers/settings-fakes.ts";

const ORIGIN = "https://app.example.com";
const NOW = new Date("2026-12-28T10:00:00Z");
const TTL = 432_000;
/** Lo que añade el frontend a cada escritura. */
const CSRF = { "X-CSRF-Protection": "1", Origin: ORIGIN };
const CLEARED = /^__session=;.*Expires=Thu, 01 Jan 1970/;

interface Options {
  enabled?: boolean;
  secure?: boolean;
  rateLimit?: RateLimitRule;
  logger?: Logger;
}

function build(options: Options = {}) {
  const users = new InMemoryUserRepository();
  const identity = new FakeIdentityProvider();
  identity.signedInAt = NOW;
  const { policy } = registrationPolicy(true);
  const cookie = { secure: options.secure ?? false };
  const allowedOrigins = [ORIGIN];
  const identifySession = new IdentifySession({ sessions: identity, users });
  const session =
    options.enabled === false ? undefined : { identifySession, cookie, allowedOrigins };
  const authenticate = requireAuth({
    identifyUser: new IdentifyUser({ accessTokens: identity, users }),
    session,
  });
  const authRouter = createAuthRouter({
    registerUser: new RegisterUser({ users, policy }),
    getUserAccess: new GetUserAccess({
      roles: new InMemoryRoleRepository(users),
      registry: testRegistry(),
    }),
    authenticate,
    verifyIdentity: new VerifyIdentity({ accessTokens: identity }),
    updateUserProfile: new UpdateUserProfile({ users }),
    registrationPolicy: policy,
  });
  const sessionRouter = createSessionRouter({
    authenticate,
    cookie,
    allowedOrigins,
    createSession: new CreateSession({
      sessions: identity,
      users,
      ttlSeconds: TTL,
      now: () => NOW,
    }),
    endAllSessions: new EndAllSessions({ identity, users }),
    ...(options.rateLimit ? { rateLimit: options.rateLimit } : {}),
  });
  return {
    app: createApp({
      routers: session ? [authRouter, sessionRouter] : [authRouter],
      ...(options.logger ? { logger: options.logger } : {}),
    }),
    users,
    identity,
  };
}

const setCookie = (res: request.Response): string =>
  String((res.headers["set-cookie"] as unknown as string[] | undefined)?.[0]);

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
    firstName: "Ana",
    lastName: "Gómez",
  });
  const user = options.inactive ? created.deactivate() : created;
  await users.add(user);
  return { user, auth: `Bearer ${token}` };
}

/** Un usuario con la sesión abierta; `cookie` es lo que el navegador envía. */
async function signIn(ctx: ReturnType<typeof build>) {
  const { user, auth } = await seedUser(ctx);
  const res = await request(ctx.app).post("/auth/session").set("Authorization", auth);
  return { user, auth, cookie: setCookie(res).split(";")[0]! };
}

describe("POST /auth/session", () => {
  it("cambia el ID token por una cookie HttpOnly, SameSite=Lax y para todo el sitio", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);

    const res = await request(ctx.app).post("/auth/session").set("Authorization", auth);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ expiresAt: new Date(NOW.getTime() + TTL * 1000).toISOString() });
    const cookie = setCookie(res);
    expect(cookie).toMatch(/^__session=session\./);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/;");
    expect(cookie).toContain(`Expires=${new Date(NOW.getTime() + TTL * 1000).toUTCString()}`);
    expect(cookie).not.toMatch(/Domain|Secure/);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("en producción la cookie es Secure", async () => {
    const ctx = build({ secure: true });
    const { auth } = await seedUser(ctx);

    const res = await request(ctx.app).post("/auth/session").set("Authorization", auth);

    expect(setCookie(res)).toContain("Secure");
  });

  it("exige un inicio de sesión de hace menos de 5 minutos", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);

    ctx.identity.signedInAt = new Date(NOW.getTime() - 5 * 60_000);
    const recent = await request(ctx.app).post("/auth/session").set("Authorization", auth);
    ctx.identity.signedInAt = new Date(NOW.getTime() - 5 * 60_000 - 1);
    const old = await request(ctx.app).post("/auth/session").set("Authorization", auth);

    expect(recent.status).toBe(201);
    expect([old.status, old.body.code]).toEqual([401, "RECENT_SIGN_IN_REQUIRED"]);
    expect(old.headers["set-cookie"]).toBeUndefined();
  });

  it("no da cookie sin usuario local, con uno inactivo, con un token inválido ni sin token", async () => {
    const ctx = build();
    const { auth: inactive } = await seedUser(ctx, { email: "luis@example.com", inactive: true });
    const unregistered = `Bearer ${ctx.identity.addAccount("uid-nadie", "nadie@example.com")}`;
    const open = (auth?: string) => {
      const req = request(ctx.app).post("/auth/session");
      return auth === undefined ? req : req.set("Authorization", auth);
    };

    const all = [
      await open(unregistered),
      await open(inactive),
      await open("Bearer expired"),
      await open("Bearer otra-cosa"),
      await open(),
    ];

    expect(all.map((res) => [res.status, res.body.code])).toEqual([
      [401, "USER_NOT_REGISTERED"],
      [403, "ACCOUNT_INACTIVE"],
      [401, "TOKEN_EXPIRED"],
      [401, "INVALID_TOKEN"],
      [401, "UNAUTHENTICATED"],
    ]);
    expect(all.every((res) => res.headers["set-cookie"] === undefined)).toBe(true);
  });

  it("una cookie no abre otra sesión: solo vale el token", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    const res = await request(ctx.app).post("/auth/session").set(CSRF).set("Cookie", cookie);

    expect(res.status).toBe(401);
  });

  it("limita los intentos fallidos, no los buenos", async () => {
    const ctx = build({ rateLimit: { windowMs: 60_000, max: 2 } });
    const { auth } = await seedUser(ctx);
    const open = (value: string) =>
      request(ctx.app).post("/auth/session").set("Authorization", value);

    for (let i = 0; i < 3; i += 1) expect((await open(auth)).status).toBe(201);
    expect((await open("Bearer malo")).status).toBe(401);
    expect((await open("Bearer malo")).status).toBe(401);
    expect((await open("Bearer malo")).status).toBe(429);
  });
});

describe("Firebase no deja crear la cookie", () => {
  let google: Server;
  let app: App;
  let denial: object;

  // El SDK de verdad contra un Google local que deniega: su error lleva dentro la petición entera, con el ID token.
  beforeAll(async () => {
    google = createServer((_req, res) => {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: denial }));
    });
    await new Promise<void>((resolve) => google.listen(0, "127.0.0.1", resolve));
    const { port } = google.address() as AddressInfo;
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", `127.0.0.1:${port}`);
    app = initializeApp({ projectId: "demo-secreto" }, "create-session-denied");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await deleteApp(app);
    await new Promise((resolve) => google.close(resolve));
  });

  it.each([
    ["código del SDK", { code: 403, message: "PERMISSION_DENIED" }],
    [
      "mensaje de Google",
      {
        code: 403,
        message: "Permission 'firebaseauth.users.createSession' denied on project demo-secreto",
        status: "PERMISSION_DENIED",
      },
    ],
  ])("es un 500 genérico y sin cookie; el motivo solo va al log (%s)", async (_name, error) => {
    denial = error;
    const lines: string[] = [];
    const ctx = build({ logger: pino({}, { write: (line: string) => void lines.push(line) }) });
    const { auth } = await seedUser(ctx);
    const real = new FirebaseIdentityProvider({ auth: () => getAuth(app) });
    ctx.identity.createSessionCookie = (token, ttl) => real.createSessionCookie(token, ttl);

    const res = await request(ctx.app).post("/auth/session").set("Authorization", auth);
    await vi.waitFor(() => expect(lines.join("")).toContain("unhandled error"));

    expect([res.status, res.body.code]).toEqual([500, "INTERNAL_ERROR"]);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(JSON.stringify([res.body, res.headers])).not.toMatch(
      /permission|firebase|demo-secreto/i,
    );
    const log = lines.join("");
    expect(log).toMatch(/insufficient-permission|createSession' denied/);
    expect(log).not.toContain(auth.replace("Bearer ", ""));
    expect(log).not.toMatch(/Bearer /);
  });
});

describe("tokens que no valen, con el SDK real", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const PROJECT = "demo-tokens";
  const UID = "uid-ana@example.com";
  /** Qué partes de Google no responden. */
  let down: { certs?: boolean; accounts?: boolean } = {};
  let google: Server;
  let app: App;

  // Un Google local: entrega nuestra clave pública y dice que la cuenta sigue vigente.
  beforeAll(async () => {
    google = createServer((req, res) => {
      const accounts = req.method === "POST";
      res.writeHead(200, { "content-type": "application/json" });
      const pem = publicKey.export({ type: "spki", format: "pem" });
      res.end(JSON.stringify(accounts ? { users: [{ localId: UID }] } : { clave: pem }));
    });
    await new Promise<void>((resolve) => google.listen(0, "127.0.0.1", resolve));
    const { port } = google.address() as AddressInfo;
    // Toda conexión del SDK acaba en ese servidor: ninguna sale a la red.
    const httpAgent = new Agent();
    httpAgent.createConnection = ({ host }) => {
      const failing = host?.startsWith("identitytoolkit") ? down.accounts : down.certs;
      // Un puerto cerrado: conexión rechazada, que el SDK no reintenta.
      return connect(failing ? 1 : port, "127.0.0.1");
    };
    const credential = {
      getAccessToken: () => Promise.resolve({ access_token: "acceso", expires_in: 3600 }),
    };
    app = initializeApp({ projectId: PROJECT, credential, httpAgent }, "bad-tokens");
  });

  afterAll(async () => {
    await deleteApp(app);
    google.closeAllConnections();
    await new Promise((resolve) => google.close(resolve));
  });

  beforeEach(() => {
    down = {};
  });

  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  // Con `typ`, como los de Firebase: es lo que hace que el SDK falle al leer un contenido cortado.
  const HEADER = { alg: "RS256", typ: "JWT", kid: "clave" };

  function token(kind: "bearer" | "cookie", claims: object = {}, key = privateKey): string {
    const issuer = kind === "bearer" ? "securetoken.google.com" : "session.firebase.google.com";
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: `https://${issuer}/${PROJECT}`,
      aud: PROJECT,
      sub: UID,
      email: "ana@example.com",
      email_verified: true,
      auth_time: now - 10,
      iat: now - 10,
      exp: now + 3600,
      firebase: { sign_in_provider: "password" },
      ...claims,
    };
    const signed = `${part(HEADER)}.${part(payload)}`;
    return `${signed}.${sign("sha256", Buffer.from(signed), key).toString("base64url")}`;
  }

  /** La API con el verificador de verdad y Ana registrada. */
  async function real() {
    const lines: string[] = [];
    const ctx = build({ logger: pino({}, { write: (line: string) => void lines.push(line) }) });
    await seedUser(ctx);
    const provider = new FirebaseIdentityProvider({ auth: () => getAuth(app) });
    ctx.identity.verifyIdToken = (value) => provider.verifyIdToken(value);
    ctx.identity.verifySignIn = (value) => provider.verifySignIn(value);
    ctx.identity.verifySessionCookie = (value) => provider.verifySessionCookie(value);
    const send = (kind: "bearer" | "cookie", value: string) =>
      kind === "bearer"
        ? request(ctx.app).get("/auth/me").set("Authorization", `Bearer ${value}`)
        : request(ctx.app).get("/auth/me").set("Cookie", `__session=${value}`);
    return { ...ctx, provider, send, log: () => lines.join("") };
  }

  const KINDS = ["bearer", "cookie"] as const;
  /** Nada que cuente cómo se verifica, ni parte del token. */
  const DETAIL = /firebase|jwt|json|syntax|decod|signature|certs|stack|node_modules|eyJ|ECONN/i;

  const BAD: [string, (good: string, kind: "bearer" | "cookie") => string][] = [
    ["cortado a mitad del contenido", (good) => cut(good)],
    ["cortado y sin firma", (good) => cut(good).replace(/[^.]*$/, "")],
    ["con la cabecera rota", (good) => good.slice(5)],
    ["con un contenido que no es JSON", (good) => replaced(good, 1, "no")],
    ["con un contenido nulo", (good) => replaced(good, 1, part(null))],
    ["con una lista por contenido", (good) => replaced(good, 1, part([]))],
    ["con la cabecera nula", (good) => replaced(good, 0, part(null))],
    ["con dos partes", (good) => good.split(".").slice(0, 2).join(".")],
    ["con cuatro partes", (good) => `${good}.x`],
    ["con las partes vacías", () => ".."],
    ["con la firma cortada", (good) => good.slice(0, -20)],
    ["sin firma", (good) => good.replace(/[^.]*$/, "")],
    ["firmado con otra clave", (_good, kind) => token(kind, {}, other.privateKey)],
    [
      "con el contenido cambiado",
      (good) => replaced(good, 1, token("bearer").split(".")[1]! + "A"),
    ],
    ["sin algoritmo", (good) => replaced(good, 0, part({ ...HEADER, alg: "none" }))],
    ["con una clave desconocida", (good) => replaced(good, 0, part({ ...HEADER, kid: "x" }))],
    ["de otro proyecto", (_good, kind) => token(kind, { aud: "otro" })],
  ];

  const replaced = (value: string, index: number, piece: string) =>
    value
      .split(".")
      .map((current, at) => (at === index ? piece : current))
      .join(".");
  const cut = (value: string) => replaced(value, 1, value.split(".")[1]!.slice(0, -8));

  it.each(KINDS)("el bueno entra (%s): los demás casos fallan por lo que dicen", async (kind) => {
    const { send } = await real();

    expect((await send(kind, token(kind))).status).toBe(200);
  });

  it.each(BAD)("%s: 401 genérico, y la cookie se descarta", async (_name, spoil) => {
    const { send, log } = await real();

    for (const kind of KINDS) {
      const res = await send(kind, spoil(token(kind), kind));
      const codes = kind === "bearer" ? ["MALFORMED_TOKEN", "INVALID_TOKEN"] : ["INVALID_SESSION"];
      expect(res.status, kind).toBe(401);
      expect(codes).toContain(res.body.code);
      expect(JSON.stringify(res.body)).not.toMatch(DETAIL);
      if (kind === "cookie") expect(setCookie(res)).toMatch(CLEARED);
    }
    expect(log()).not.toMatch(/unhandled error|eyJ|ana@example/);
  });

  it("cortado por cualquier sitio, el proveedor siempre dice que el token no vale", async () => {
    const { provider } = await real();
    const verify = {
      bearer: (value: string) => provider.verifyIdToken(value),
      cookie: (value: string) => provider.verifySessionCookie(value),
    };

    for (const kind of KINDS) {
      const good = token(kind);
      for (let length = 0; length < good.length; length += 5) {
        const error: unknown = await verify[kind](good.slice(0, length)).catch((e: unknown) => e);
        expect(error, `${kind}, ${length}`).toHaveProperty("name", "IdentityProviderError");
      }
    }
  });

  it("un token cortado tampoco abre sesión: 401 y sin cookie", async () => {
    const ctx = await real();

    const res = await request(ctx.app)
      .post("/auth/session")
      .set("Authorization", `Bearer ${cut(token("bearer"))}`);

    expect([res.status, res.body.code]).toEqual([401, "MALFORMED_TOKEN"]);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it.each([
    ["bearer", "los certificados", { certs: true }],
    ["cookie", "los certificados", { certs: true }],
    ["cookie", "las cuentas", { accounts: true }],
  ] as const)(
    "%s: si Google no da %s es un 500, no un token inválido, y la cookie se conserva",
    async (kind, _what, failure) => {
      const { send, log } = await real();
      const good = token(kind);

      down = failure;
      const failed = await send(kind, good);
      down = {};
      const retried = await send(kind, good);

      expect([failed.status, failed.body.code]).toEqual([500, "INTERNAL_ERROR"]);
      expect(failed.headers["set-cookie"]).toBeUndefined();
      expect(JSON.stringify(failed.body)).not.toMatch(DETAIL);
      expect(log()).toContain("unhandled error");
      expect(log()).not.toContain(good);
      expect(retried.status).toBe(200);
    },
  );
});

describe("peticiones con la cookie de sesión", () => {
  it("identifica al usuario, también entre otras cookies", async () => {
    const ctx = build();
    const { cookie, user } = await signIn(ctx);

    const res = await request(ctx.app).get("/auth/me").set("Cookie", `a=1; ${cookie}; b=2`);

    expect(res.status).toBe(200);
    expect(res.body.user.publicId).toBe(user.publicId);
  });

  it("si hay Authorization solo cuenta el Bearer, aunque no sirva", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    for (const value of ["Bearer otra-cosa", "Basic abc", ""]) {
      const res = await request(ctx.app)
        .get("/auth/me")
        .set("Cookie", cookie)
        .set("Authorization", value);
      expect(res.status).toBe(401);
    }
  });

  it("el Bearer sigue entrando igual, sin cabecera CSRF", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);

    const res = await request(ctx.app)
      .patch("/auth/me")
      .set("Authorization", auth)
      .send({ firstName: "Eva" });

    expect([res.status, res.body.user.firstName]).toEqual([200, "Eva"]);
  });

  it("un ID token no vale como cookie, ni una cookie como Bearer", async () => {
    const ctx = build();
    const { cookie, auth } = await signIn(ctx);

    const tokenAsCookie = await request(ctx.app)
      .get("/auth/me")
      .set("Cookie", `__session=${auth.replace("Bearer ", "")}`);
    const cookieAsToken = await request(ctx.app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${cookie.replace("__session=", "")}`);

    expect([tokenAsCookie.status, tokenAsCookie.body.code]).toEqual([401, "INVALID_SESSION"]);
    expect([cookieAsToken.status, cookieAsToken.body.code]).toEqual([401, "INVALID_TOKEN"]);
  });

  it.each([
    ["manipulada", "session.falsa", "INVALID_SESSION"],
    ["caducada", "expired", "SESSION_EXPIRED"],
  ])("una cookie %s responde 401 y se descarta", async (_name, value, code) => {
    const res = await request(build().app).get("/auth/me").set("Cookie", `__session=${value}`);

    expect([res.status, res.body.code]).toEqual([401, code]);
    expect(setCookie(res)).toMatch(CLEARED);
  });

  it("una sesión revocada en Firebase deja de entrar en la siguiente petición", async () => {
    const ctx = build();
    const { cookie, user } = await signIn(ctx);

    await ctx.identity.revokeSessions(user.firebaseUid);
    const res = await request(ctx.app).get("/auth/me").set("Cookie", cookie);

    expect([res.status, res.body.code]).toEqual([401, "INVALID_SESSION"]);
  });

  it("un usuario desactivado deja de entrar enseguida", async () => {
    const ctx = build();
    const { cookie, user } = await signIn(ctx);

    await ctx.users.update(user.deactivate());
    const res = await request(ctx.app).get("/auth/me").set("Cookie", cookie);

    expect([res.status, res.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
  });

  it("si Firebase no responde es un 500 y la cookie se conserva", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    ctx.identity.failNext = { verifySessionCookie: new Error("ECONNRESET") };
    const failed = await request(ctx.app).get("/auth/me").set("Cookie", cookie);
    const retried = await request(ctx.app).get("/auth/me").set("Cookie", cookie);

    expect(failed.status).toBe(500);
    expect(failed.headers["set-cookie"]).toBeUndefined();
    expect(retried.status).toBe(200);
  });

  it("el registro no admite la cookie", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    const res = await request(ctx.app)
      .post("/auth/register")
      .set(CSRF)
      .set("Cookie", cookie)
      .send({ firstName: "Ana", lastName: "Gómez" });

    expect(res.status).toBe(401);
  });
});

describe("CSRF en las escrituras con cookie", () => {
  const write = (ctx: ReturnType<typeof build>, cookie: string, headers: Record<string, string>) =>
    request(ctx.app)
      .patch("/auth/me")
      .set("Cookie", cookie)
      .set(headers)
      .send({ firstName: "Eva" });

  it.each([
    ["sin la cabecera propia", { Origin: ORIGIN }, "CSRF_HEADER_MISSING"],
    ["desde otro origen", { ...CSRF, Origin: "https://evil.example.com" }, "ORIGIN_NOT_ALLOWED"],
    ["desde un origen opaco", { ...CSRF, Origin: "null" }, "ORIGIN_NOT_ALLOWED"],
  ])("rechaza una %s y no cambia nada", async (_name, headers, code) => {
    const ctx = build();
    const { cookie, user } = await signIn(ctx);

    const res = await write(ctx, cookie, headers as unknown as Record<string, string>);

    expect([res.status, res.body.code]).toEqual([403, code]);
    expect((await ctx.users.findByPublicId(user.publicId))?.firstName).toBe("Ana");
  });

  it("admite la del frontend", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    const res = await write(ctx, cookie, CSRF);

    expect([res.status, res.body.user.firstName]).toEqual([200, "Eva"]);
  });
});

describe("cerrar sesión", () => {
  it("logout borra la cookie de este navegador; una copia sigue valiendo hasta caducar", async () => {
    const ctx = build();
    const { cookie } = await signIn(ctx);

    const res = await request(ctx.app).post("/auth/logout").set(CSRF).set("Cookie", cookie);
    const copy = await request(ctx.app).get("/auth/me").set("Cookie", cookie);

    expect(res.status).toBe(204);
    expect(setCookie(res)).toMatch(CLEARED);
    expect(copy.status).toBe(200);
  });

  it("logout sirve con la cookie caducada, pero no sin la cabecera CSRF", async () => {
    const { app } = build();

    const expired = await request(app)
      .post("/auth/logout")
      .set(CSRF)
      .set("Cookie", "__session=expired");
    const forged = await request(app).post("/auth/logout").set("Cookie", "__session=expired");

    expect(expired.status).toBe(204);
    expect([forged.status, forged.body.code]).toEqual([403, "CSRF_HEADER_MISSING"]);
    expect(forged.headers["set-cookie"]).toBeUndefined();
  });

  it("logout-all cierra todas las sesiones, también una cookie robada", async () => {
    const ctx = build();
    const { cookie, auth } = await signIn(ctx);
    const other = await request(ctx.app).post("/auth/session").set("Authorization", auth);
    const stolen = setCookie(other).split(";")[0]!;

    const forged = await request(ctx.app).post("/auth/logout-all").set("Cookie", cookie);
    const res = await request(ctx.app).post("/auth/logout-all").set(CSRF).set("Cookie", cookie);

    expect(forged.status).toBe(403);
    expect(res.status).toBe(204);
    expect(setCookie(res)).toMatch(CLEARED);
    for (const value of [cookie, stolen]) {
      expect((await request(ctx.app).get("/auth/me").set("Cookie", value)).status).toBe(401);
    }
  });

  it("logout-all también admite el Bearer y exige una sesión", async () => {
    const ctx = build();
    const { auth } = await seedUser(ctx);

    const withToken = await request(ctx.app).post("/auth/logout-all").set("Authorization", auth);
    const anonymous = await request(ctx.app).post("/auth/logout-all").set(CSRF);

    expect([withToken.status, anonymous.status]).toEqual([204, 401]);
  });
});

describe("con la cookie desactivada", () => {
  it("no hay rutas de sesión y la cookie se ignora", async () => {
    const ctx = build({ enabled: false });
    const { auth } = await seedUser(ctx);

    const open = await request(ctx.app).post("/auth/session").set("Authorization", auth);
    const me = await request(ctx.app).get("/auth/me").set("Cookie", "__session=expired");

    expect(open.status).toBe(404);
    expect([me.status, me.body.code]).toEqual([401, "UNAUTHENTICATED"]);
    expect(me.headers["set-cookie"]).toBeUndefined();
  });
});
