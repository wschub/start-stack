import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaSettingsRepository } from "../../../../src/contexts/settings/infrastructure/database/prisma-settings.repository.ts";
import { User } from "../../../../src/contexts/identity/domain/aggregates/user.ts";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

describe("PrismaSettingsRepository (Postgres real)", () => {
  let db: TestDatabase;
  let settings: PrismaSettingsRepository;
  let ana: User;

  beforeAll(async () => {
    db = await startTestDatabase();
    settings = new PrismaSettingsRepository(db.prisma);
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.appSetting.deleteMany();
    await db.prisma.user.deleteMany();
    ana = User.create({
      email: "ana@example.com",
      passwordHash: "h",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await new PrismaUserRepository(db.prisma).add(ana);
  });

  it("la migración crea la tabla vacía: no hay valores iniciales en la base", async () => {
    expect(await settings.findAll()).toEqual([]);
  });

  it("guarda y lee un booleano, con quién lo cambió", async () => {
    const stored = await settings.upsert("public_registration", true, ana.publicId);

    expect(stored).toMatchObject({
      key: "public_registration",
      value: true,
      updatedBy: { publicId: ana.publicId, email: "ana@example.com" },
    });
    expect(await settings.findAll()).toHaveLength(1);
  });

  it("upsert reemplaza el valor y actualiza updatedAt y updatedBy", async () => {
    const first = await settings.upsert("public_registration", true, ana.publicId);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const second = await settings.upsert("public_registration", false, null);

    expect(second.value).toBe(false);
    expect(second.updatedBy).toBeNull();
    expect(second.updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
    expect(await settings.findAll()).toHaveLength(1);
  });

  it("un valor null (JSON) y un UUID se guardan y se leen tal cual", async () => {
    await settings.upsert("default_registration_role", null, null);
    expect((await settings.findAll())[0]?.value).toBeNull();

    const id = "00000000-0000-4000-8000-000000000001";
    await settings.upsert("default_registration_role", id, null);
    expect((await settings.findAll())[0]?.value).toBe(id);
  });

  it("delete quita la fila y es idempotente", async () => {
    await settings.upsert("public_registration", true, null);

    await settings.delete("public_registration");
    await settings.delete("public_registration");

    expect(await settings.findAll()).toEqual([]);
  });

  it("si se borra el usuario, el valor se conserva y updatedBy queda en null (ON DELETE SET NULL)", async () => {
    await settings.upsert("public_registration", true, ana.publicId);

    await db.prisma.user.deleteMany();

    const [row] = await settings.findAll();
    expect(row).toMatchObject({ value: true, updatedBy: null });
  });
});
