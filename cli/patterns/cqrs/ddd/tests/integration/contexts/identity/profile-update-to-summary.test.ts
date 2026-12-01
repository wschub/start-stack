import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeTestApp, superAdminAuth } from "../../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

/**
 * De punta a punta con Postgres real: `PATCH /users/:id` deja el cambio en el outbox (en la misma transacción
 * que el usuario), el dispatcher lo entrega y el modelo de lectura `user_summaries` lo refleja, visible en
 * `GET /users/summaries`. Repetir la entrega no cambia nada (idempotencia por `processed_messages`).
 */
describe("PATCH /users/:id → outbox → user_summaries (Postgres real)", () => {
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

  it("el cambio de perfil llega al modelo de lectura y repetir la entrega no lo altera", async () => {
    const auth = await superAdminAuth(composed, db);
    const created = await request(composed.app).post("/users").set("Authorization", auth).send({
      email: "ana@example.com",
      password: "una-clave-bastante-larga",
      firstName: "Ana",
      lastName: "Gómez",
    });
    expect(created.status).toBe(201);
    const id = created.body.user.publicId as string;
    await composed.dispatchOutbox.execute();

    const patched = await request(composed.app)
      .patch(`/users/${id}`)
      .set("Authorization", auth)
      .send({ firstName: "Anita", lastName: "Gómez Ruiz" });
    expect(patched.status).toBe(200);
    expect(
      (await db.prisma.userSummary.findUniqueOrThrow({ where: { publicId: id } })).firstName,
    ).toBe("Ana");

    await composed.dispatchOutbox.execute();
    await composed.dispatchOutbox.execute();

    const list = await request(composed.app)
      .get("/users/summaries?q=anita")
      .set("Authorization", auth);
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({
        publicId: id,
        email: "ana@example.com",
        firstName: "Anita",
        lastName: "Gómez Ruiz",
      }),
    ]);
    expect(list.body.meta.total).toBe(1);
  });
});
