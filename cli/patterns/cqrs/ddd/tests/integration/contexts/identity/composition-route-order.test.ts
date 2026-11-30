import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeApp } from "../../../../src/composition.ts";
import { loadEnv } from "../../../../src/config/env.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

const PASSWORD = "una-clave-bastante-larga";

/**
 * La app compuesta, como arranca en producción: `GET /users/summaries` tiene que llegar a su propia ruta y no a
 * `/users/:id`. Si el orden de montaje cambiara, `summaries` se tomaría por un id y la respuesta no sería una lista.
 */
describe("GET /users/summaries con la app compuesta (Postgres real)", () => {
  let db: TestDatabase;
  let composed: ReturnType<typeof composeApp>;

  beforeAll(async () => {
    db = await startTestDatabase();
    composed = composeApp(
      loadEnv({
        NODE_ENV: "test",
        DATABASE_URL: db.url,
        JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-summaries",
        LOG_LEVEL: "silent",
      }),
    );
  });

  afterAll(async () => {
    await composed?.shutdown();
    await db?.stop();
  });

  it("con permiso responde la lista del modelo de lectura, no el detalle de un usuario", async () => {
    await composed.createSuperAdmin.execute({
      email: "root@example.com",
      password: PASSWORD,
      firstName: "Root",
      lastName: "Admin",
    });
    const login = await request(composed.app)
      .post("/auth/login")
      .send({ email: "root@example.com", password: PASSWORD });
    expect(login.status).toBe(200);
    const auth = `Bearer ${login.body.accessToken}`;

    const list = await request(composed.app).get("/users/summaries").set("Authorization", auth);

    expect(list.status).toBe(200);
    expect(list.body).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
  });

  it("sin token no hay acceso a la lista", async () => {
    expect((await request(composed.app).get("/users/summaries")).status).toBe(401);
  });
});
