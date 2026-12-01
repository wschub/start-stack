import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeTestApp, superAdminAuth } from "../../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

/**
 * La app compuesta, como arranca en producción: `GET /users/summaries` tiene que llegar a su propia ruta y no a
 * `/users/:id`. Si el orden de montaje cambiara, `summaries` se tomaría por un id y la respuesta no sería una lista.
 */
describe("GET /users/summaries con la app compuesta (Postgres real)", () => {
  let db: TestDatabase;
  let composed: ReturnType<typeof composeTestApp>;

  beforeAll(async () => {
    db = await startTestDatabase();
    composed = composeTestApp(db.url);
  });

  afterAll(async () => {
    await composed?.shutdown();
    await db?.stop();
  });

  it("con permiso responde la lista del modelo de lectura, no el detalle de un usuario", async () => {
    const auth = await superAdminAuth(composed, db);

    const list = await request(composed.app).get("/users/summaries").set("Authorization", auth);

    expect(list.status).toBe(200);
    expect(list.body).toEqual({
      data: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
    });
  });

  it("sin token no hay acceso a la lista", async () => {
    expect((await request(composed.app).get("/users/summaries")).status).toBe(401);
  });
});
