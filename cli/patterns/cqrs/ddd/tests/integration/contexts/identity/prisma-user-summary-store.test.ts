import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ListQuery } from "../../../../src/shared/pagination.ts";
import { PrismaUserSummaryStore } from "../../../../src/contexts/identity/infrastructure/database/prisma-user-summary-store.ts";
import { userRow } from "../../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const LUIS = "22222222-2222-4222-8222-222222222222";
const T0 = new Date("2026-11-29T10:00:00.000Z");
const T1 = new Date("2026-11-29T11:00:00.000Z");

const query = (overrides: Partial<ListQuery> = {}): ListQuery => ({
  page: 1,
  pageSize: 20,
  sort: [{ field: "email", direction: "asc" }],
  q: undefined,
  filters: {},
  ...overrides,
});

const upsert = (
  messageId: string,
  occurredAt: Date,
  overrides: Partial<{ email: string; status: string }> = {},
) => ({
  kind: "upsert" as const,
  messageId,
  occurredAt,
  summary: {
    publicId: ANA,
    email: overrides.email ?? "ana@example.com",
    firstName: "Ana",
    lastName: "Gómez",
    status: overrides.status ?? "ACTIVE",
  },
});

describe("PrismaUserSummaryStore (Postgres real)", () => {
  let db: TestDatabase;
  let store: PrismaUserSummaryStore;

  beforeAll(async () => {
    db = await startTestDatabase();
    store = new PrismaUserSummaryStore(db.prisma);
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.processedMessage.deleteMany();
    await db.prisma.userSummary.deleteMany();
  });

  it("aplica un cambio una sola vez: el mismo mensaje repetido es un duplicado", async () => {
    expect(await store.apply(upsert("m-1", T0))).toBe("applied");
    expect(await store.apply(upsert("m-1", T0, { email: "otro@example.com" }))).toBe("duplicate");
    expect(
      (await db.prisma.userSummary.findUniqueOrThrow({ where: { publicId: ANA } })).email,
    ).toBe("ana@example.com");
  });

  it("un cambio más viejo que lo guardado no pisa nada, aunque llegue después", async () => {
    await store.apply(upsert("m-new", T1, { status: "INACTIVE" }));

    expect(await store.apply(upsert("m-old", T0, { status: "ACTIVE" }))).toBe("stale");
    expect(
      (await db.prisma.userSummary.findUniqueOrThrow({ where: { publicId: ANA } })).status,
    ).toBe("INACTIVE");
  });

  it("un cambio más reciente sí actualiza la fila", async () => {
    await store.apply(upsert("m-1", T0));

    expect(await store.apply(upsert("m-2", T1, { email: "nueva@example.com" }))).toBe("applied");
    expect(
      (await db.prisma.userSummary.findUniqueOrThrow({ where: { publicId: ANA } })).email,
    ).toBe("nueva@example.com");
  });

  it("un borrado elimina la fila", async () => {
    await store.apply(upsert("m-1", T0));

    await store.apply({ kind: "delete", messageId: "m-2", occurredAt: T1, publicId: ANA });

    expect(await db.prisma.userSummary.count({ where: { publicId: ANA } })).toBe(0);
  });

  it("lista ordenada por correo, con paginación y búsqueda sin distinguir mayúsculas", async () => {
    await store.apply(upsert("m-1", T0));
    await store.apply({
      kind: "upsert",
      messageId: "m-2",
      occurredAt: T0,
      summary: {
        publicId: LUIS,
        email: "luis@example.com",
        firstName: "Luis",
        lastName: "Pérez",
        status: "ACTIVE",
      },
    });

    const page = await store.list(query({ page: 2, pageSize: 1 }));
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.email)).toEqual(["luis@example.com"]);
    expect(
      (await store.list(query({ pageSize: 10, q: "ANA" }))).items.map((item) => item.publicId),
    ).toEqual([ANA]);
  });

  it("ordena por la lista blanca, filtra por estado y trata % y _ como texto, no como comodines", async () => {
    await store.apply(upsert("m-1", T0));
    await store.apply({
      kind: "upsert",
      messageId: "m-2",
      occurredAt: T0,
      summary: {
        publicId: LUIS,
        email: "luis@example.com",
        firstName: "Luis",
        lastName: "Pérez",
        status: "INACTIVE",
      },
    });

    const desc = await store.list(query({ sort: [{ field: "email", direction: "desc" }] }));
    const inactive = await store.list(query({ filters: { status: "INACTIVE" } }));
    const percent = await store.list(query({ q: "%" }));
    const underscore = await store.list(query({ q: "_" }));

    expect(desc.items.map((item) => item.publicId)).toEqual([LUIS, ANA]);
    expect(inactive.items.map((item) => item.publicId)).toEqual([LUIS]);
    expect(percent.total).toBe(0);
    expect(underscore.total).toBe(0);
  });

  it("el backfill de la migración copia a user_summaries los usuarios que ya existían", async () => {
    await db.prisma.user.create({
      data: {
        publicId: LUIS,
        ...userRow({ email: "previo@example.com", firstName: "Luis", lastName: "Pérez" }),
      },
    });
    const migrations = join(process.cwd(), "prisma", "migrations");
    const folder = readdirSync(migrations).find((name) => name.endsWith("_add_user_summaries"));
    if (!folder) throw new Error("no existe la migración add_user_summaries");
    const sql = readFileSync(join(migrations, folder, "migration.sql"), "utf8");
    const backfill = sql.slice(sql.indexOf('INSERT INTO "user_summaries"'));

    await db.prisma.$executeRawUnsafe(backfill);

    expect(await db.prisma.userSummary.findUnique({ where: { publicId: LUIS } })).toMatchObject({
      email: "previo@example.com",
      status: "ACTIVE",
    });
  });
});
