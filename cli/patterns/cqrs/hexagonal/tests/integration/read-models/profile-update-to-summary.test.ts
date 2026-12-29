import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaUserRepository } from "../../../src/modules/users/infrastructure/database/prisma-user.repository.ts";
import { composeTestApp, superAdminAuth, userRow } from "../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../helpers/postgres.ts";

/**
 * De punta a punta con Postgres real: `PATCH /users/:id` deja el cambio en el outbox (en la misma transacción
 * que el usuario), el dispatcher lo entrega y el modelo de lectura `user_summaries` lo refleja, visible en
 * `GET /users/summaries`. Repetir la entrega no cambia nada (idempotencia por `processed_messages`).
 */
const ID = "11111111-1111-4111-8111-111111111111";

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
    // El usuario ya existe en la base (sin pasar por la API, así vale con jwt y con firebase).
    const id = ID;
    await db.prisma.user.create({
      data: {
        publicId: id,
        ...userRow({ email: "ana@example.com", firstName: "Ana", lastName: "Gómez" }),
      },
    });

    const patched = await request(composed.app)
      .patch(`/users/${id}`)
      .set("Authorization", auth)
      .send({ firstName: "Anita", lastName: "Gómez Ruiz" });
    expect(patched.status).toBe(200);
    // El modelo de lectura se actualiza por el outbox, no dentro de la petición.
    expect(await db.prisma.userSummary.count({ where: { publicId: id } })).toBe(0);
    expect(await db.prisma.outboxMessage.count({ where: { processedAt: null } })).toBeGreaterThan(
      0,
    );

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

  it("editar el perfil con una lectura anterior a la desactivación anota el estado guardado, no el leído", async () => {
    const publicId = "22222222-2222-4222-8222-222222222222";
    await db.prisma.user.create({
      data: {
        publicId,
        ...userRow({ email: "eva@example.com", firstName: "Eva", lastName: "Sol" }),
      },
    });
    const users = new PrismaUserRepository(db.prisma);
    const [first, second] = [
      await users.findByPublicId(publicId),
      await users.findByPublicId(publicId),
    ];

    await users.update(first!.deactivate());
    await users.update(second!.updateProfile({ firstName: "Evita" }));

    const last = await db.prisma.outboxMessage.findFirst({ orderBy: { id: "desc" } });
    expect(last?.payload).toMatchObject({ publicId, firstName: "Evita", status: "INACTIVE" });
  });
});
