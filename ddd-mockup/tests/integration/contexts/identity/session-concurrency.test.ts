import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { composeApp } from "../../../../src/composition.ts";
import { loadEnv } from "../../../../src/config/env.ts";
import { hashResetToken } from "../../../../src/contexts/identity/domain/services/password-reset-secret.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

const EMAIL = "ana@example.com";
const PASSWORD = "una-clave-bastante-larga";
const CHANGED = "otra-clave-bastante-larga";
const RECOVERED = "clave-recuperada-bastante-larga";
const ORIGIN = "https://app.example.com";

/** Dónde se detiene la primera operación de cada caso. */
const SAVING_SESSION = 1;
const CLOSING_SESSIONS = 2;
const SAVING_PASSWORD = 3;

/**
 * Las operaciones sobre las sesiones de una persona van de una en una. Para no depender del azar, la base detiene la
 * primera a mitad de camino y la segunda empieza entonces. Por HTTP y con Postgres real.
 */
describe("operaciones simultáneas sobre las sesiones de una persona (Postgres real)", () => {
  let db: TestDatabase;
  let app: ReturnType<typeof composeApp>["app"];
  let shutdown: () => Promise<void>;

  beforeAll(async () => {
    db = await startTestDatabase();
    await db.prisma.$executeRaw`
      CREATE FUNCTION pause() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock_shared(TG_ARGV[0]::bigint); RETURN NEW; END $$`;
    await db.prisma.$executeRaw`
      CREATE TRIGGER pause_saving_session BEFORE INSERT ON refresh_tokens
      FOR EACH ROW EXECUTE FUNCTION pause(1)`;
    await db.prisma.$executeRaw`
      CREATE TRIGGER pause_closing_sessions BEFORE UPDATE OF "revokedAt" ON refresh_tokens
      FOR EACH ROW EXECUTE FUNCTION pause(2)`;
    await db.prisma.$executeRaw`
      CREATE TRIGGER pause_saving_password BEFORE UPDATE OF "passwordHash" ON users
      FOR EACH ROW EXECUTE FUNCTION pause(3)`;
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.user.deleteMany();
    // Una aplicación por caso: así los límites de intentos empiezan de cero.
    const composed = composeApp(
      loadEnv({
        NODE_ENV: "test",
        DATABASE_URL: db.url,
        JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-e2e",
        LOG_LEVEL: "silent",
        CORS_ORIGINS: ORIGIN,
      }),
    );
    app = composed.app;
    shutdown = composed.shutdown;
    await composed.createSuperAdmin.execute({
      email: EMAIL,
      password: PASSWORD,
      firstName: "Ana",
      lastName: "Gómez",
    });
  });

  afterEach(async () => {
    await shutdown?.();
  });

  const login = async (password = PASSWORD) =>
    request(app).post("/auth/login").send({ email: EMAIL, password });

  const withCookie = async (path: string, session: request.Response) => {
    const cookies = (session.headers["set-cookie"] as unknown as string[] | undefined) ?? [];
    return request(app)
      .post(path)
      .set("Cookie", cookies.map((cookie) => cookie.split(";")[0]).join("; "))
      .set("Origin", ORIGIN)
      .set("X-CSRF-Protection", "1");
  };
  const refresh = (session: request.Response) => withCookie("/auth/refresh", session);
  const logout = (session: request.Response) => withCookie("/auth/logout", session);

  const change = async (session: request.Response, newPassword = CHANGED) =>
    request(app)
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${session.body.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword });

  /** Prepara una recuperación por enlace y devuelve la función que la canjea. */
  async function prepareReset() {
    const token = randomUUID();
    await db.prisma.passwordReset.create({
      data: {
        publicId: randomUUID(),
        method: "LINK",
        secretHash: hashResetToken(token),
        expiresAt: new Date(Date.now() + 600_000),
        user: { connect: { email: EMAIL } },
      },
    });
    return async () =>
      request(app).post("/auth/password/reset").send({ token, password: RECOVERED });
  }

  /** Sesiones que todavía se podrían renovar. */
  const open = () => db.prisma.refreshToken.count({ where: { usedAt: null, revokedAt: null } });

  async function until(condition: () => Promise<boolean>): Promise<void> {
    const limit = Date.now() + 10_000;
    while (!(await condition())) {
      if (Date.now() > limit) throw new Error("las operaciones no llegaron a coincidir");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  const waiting = async (): Promise<number> => {
    const [row] = await db.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return row?.total ?? 0;
  };

  /** Empieza `first`, lo detiene en `point`, empieza `second` y sigue cuando este termina o se queda esperando. */
  async function overlap(
    point: number,
    first: () => Promise<request.Response>,
    second: () => Promise<request.Response>,
  ): Promise<[request.Response, request.Response]> {
    const running = await db.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${point}::bigint)`;
        const one = first();
        await until(async () => (await waiting()) >= 1);
        let finished = false;
        const two = second().finally(() => {
          finished = true;
        });
        await until(async () => finished || (await waiting()) >= 2);
        return [one, two] as const;
      },
      { timeout: 30_000 },
    );
    return Promise.all(running);
  }

  describe("mientras se guarda una sesión", () => {
    it("renovar y cerrar sesión: no queda ninguna abierta", async () => {
      const session = await login();
      const [renewed, closed] = await overlap(
        SAVING_SESSION,
        () => refresh(session),
        () => logout(session),
      );

      expect(closed.status).toBe(204);
      expect(await open()).toBe(0);
      expect((await refresh(renewed)).status).toBe(401);
    });

    it("renovar y cambiar la contraseña: solo queda la sesión del cambio", async () => {
      const [mine, other] = [await login(), await login()];
      const [renewed, changed] = await overlap(
        SAVING_SESSION,
        () => refresh(other),
        () => change(mine),
      );

      expect(changed.status).toBe(200);
      expect(await open()).toBe(1);
      expect((await refresh(renewed)).status).toBe(401);
      expect((await refresh(changed)).status).toBe(200);
    });

    it("renovar y recuperar la contraseña: no queda ninguna abierta", async () => {
      const session = await login();
      const reset = await prepareReset();
      const [renewed, recovered] = await overlap(SAVING_SESSION, () => refresh(session), reset);

      expect(recovered.status).toBe(204);
      expect(await open()).toBe(0);
      expect((await refresh(renewed)).status).toBe(401);
    });

    it("entrar y cambiar la contraseña: solo queda la sesión del cambio", async () => {
      const mine = await login();
      const [entered, changed] = await overlap(
        SAVING_SESSION,
        () => login(),
        () => change(mine),
      );

      expect(changed.status).toBe(200);
      expect(await open()).toBe(1);
      expect((await refresh(entered)).status).toBe(401);
      expect((await refresh(changed)).status).toBe(200);
    });

    it("entrar y recuperar la contraseña: no queda ninguna abierta", async () => {
      const reset = await prepareReset();
      const [, recovered] = await overlap(SAVING_SESSION, () => login(), reset);

      expect(recovered.status).toBe(204);
      expect(await open()).toBe(0);
    });

    it("cambiar y recuperar la contraseña: vale la recuperada y no queda ninguna abierta", async () => {
      const session = await login();
      const reset = await prepareReset();
      const [, recovered] = await overlap(SAVING_SESSION, () => change(session), reset);

      expect(recovered.status).toBe(204);
      expect(await open()).toBe(0);
      expect((await login(RECOVERED)).status).toBe(200);
    });
  });

  describe("mientras se cierran las sesiones", () => {
    it("cerrar sesión y renovar: la renovación se rechaza", async () => {
      const session = await login();
      const [closed, renewed] = await overlap(
        CLOSING_SESSIONS,
        () => logout(session),
        () => refresh(session),
      );

      expect([closed.status, renewed.status]).toEqual([204, 401]);
      expect(await open()).toBe(0);
    });

    it("cambiar la contraseña y renovar: la renovación se rechaza", async () => {
      const [mine, other] = [await login(), await login()];
      const [changed, renewed] = await overlap(
        CLOSING_SESSIONS,
        () => change(mine),
        () => refresh(other),
      );

      expect([changed.status, renewed.status]).toEqual([200, 401]);
      expect(await open()).toBe(1);
      expect((await refresh(changed)).status).toBe(200);
    });

    it("recuperar la contraseña y renovar: la renovación se rechaza", async () => {
      const session = await login();
      const reset = await prepareReset();
      const [recovered, renewed] = await overlap(CLOSING_SESSIONS, reset, () => refresh(session));

      expect([recovered.status, renewed.status]).toEqual([204, 401]);
      expect(await open()).toBe(0);
    });
  });

  describe("mientras se guarda la contraseña", () => {
    it("dos cambios desde la misma contraseña: solo vale uno", async () => {
      const [one, two] = [await login(), await login()];
      const results = await overlap(
        SAVING_PASSWORD,
        () => change(one),
        () => change(two, RECOVERED),
      );

      expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
      expect(results.find((res) => res.status === 401)?.body.code).toBe("PASSWORD_CHANGED");
      expect(await open()).toBe(1);
    });

    it("cambiar la contraseña y entrar con la anterior: la sesión no se abre", async () => {
      const mine = await login();
      const [changed, entered] = await overlap(
        SAVING_PASSWORD,
        () => change(mine),
        () => login(),
      );

      expect([changed.status, entered.status]).toEqual([200, 401]);
      expect(entered.body.code).toBe("INVALID_CREDENTIALS");
      expect(await open()).toBe(1);
    });

    it("recuperar la contraseña y entrar con la anterior: la sesión no se abre", async () => {
      const reset = await prepareReset();
      const [recovered, entered] = await overlap(SAVING_PASSWORD, reset, () => login());

      expect([recovered.status, entered.status]).toEqual([204, 401]);
      expect(await open()).toBe(0);
    });

    it("recuperar y cambiar la contraseña: vale la recuperada", async () => {
      const session = await login();
      const reset = await prepareReset();
      const [recovered, changed] = await overlap(SAVING_PASSWORD, reset, () => change(session));

      expect([recovered.status, changed.status]).toEqual([204, 401]);
      expect(await open()).toBe(0);
      expect((await login(RECOVERED)).status).toBe(200);
    });
  });
});
