import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { makeUser } from "../../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

/**
 * Los eventos de identity llegan al outbox (dentro de la misma transacción que el cambio), no solo al bus en
 * proceso: un alta y un cambio de estado dejan su fila de outbox con el estado completo del evento.
 */
describe("eventos de identity en el outbox (Postgres real)", () => {
  let db: TestDatabase;
  let users: PrismaUserRepository;

  beforeAll(async () => {
    db = await startTestDatabase();
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.outboxMessage.deleteMany();
    await db.prisma.processedMessage.deleteMany();
    await db.prisma.userSummary.deleteMany();
    await db.prisma.user.deleteMany();
    users = new PrismaUserRepository(db.prisma);
  });

  it("el alta anota user.registered con email, nombre, apellido y estado", async () => {
    await users.add(makeUser({ firstName: "Ana" }));

    const [row] = await db.prisma.outboxMessage.findMany({ where: { topic: "user.registered" } });
    expect(row?.payload).toMatchObject({
      name: "user.registered",
      email: "ana@example.com",
      firstName: "Ana",
      lastName: "Gómez",
      status: "ACTIVE",
    });
  });

  it("desactivar anota user.status_changed con el estado completo", async () => {
    const ana = makeUser({ firstName: "Ana" });
    await users.add(ana);

    const stored = await users.findByPublicId(ana.publicId);
    await users.update(stored!.deactivate());

    const rows = await db.prisma.outboxMessage.findMany({
      where: { topic: "user.status_changed" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload).toMatchObject({
      userId: ana.publicId,
      email: "ana@example.com",
      firstName: "Ana",
      lastName: "Gómez",
      status: "INACTIVE",
    });
  });

  it("editar el perfil con una lectura anterior a la desactivación anota el estado guardado, no el leído", async () => {
    const ana = makeUser({ firstName: "Ana" });
    await users.add(ana);
    const [first, second] = [
      await users.findByPublicId(ana.publicId),
      await users.findByPublicId(ana.publicId),
    ];

    await users.update(first!.deactivate());
    await users.update(second!.updateProfile({ firstName: "Eva" }));

    const [row] = await db.prisma.outboxMessage.findMany({
      where: { topic: "user.profile_updated" },
    });
    expect(row?.payload).toMatchObject({ firstName: "Eva", status: "INACTIVE" });
  });

  it("si la escritura del usuario falla, no queda ningún evento en el outbox", async () => {
    const ana = makeUser({ firstName: "Ana" });
    await users.add(ana);

    await expect(users.add(makeUser({ firstName: "Otra" }))).rejects.toThrow();

    expect(await db.prisma.outboxMessage.count({ where: { topic: "user.registered" } })).toBe(1);
  });
});
