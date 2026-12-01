import { randomUUID } from "node:crypto";
import type { ListQuery } from "../../../../src/shared/pagination.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type NewUserInput,
  User,
} from "../../../../src/contexts/identity/domain/aggregates/user.ts";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { RecordingEventBus } from "../../../helpers/event-fakes.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

describe("PrismaUserRepository (Postgres real)", () => {
  let db: TestDatabase;
  let repository: PrismaUserRepository;

  beforeAll(async () => {
    db = await startTestDatabase();
    repository = new PrismaUserRepository(db.prisma);
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.user.deleteMany();
  });

  const newUser = (overrides: Partial<NewUserInput> = {}) =>
    User.create({
      email: "ana@example.com",
      passwordHash: "hash",
      firstName: "Ana",
      lastName: "Gómez",
      ...overrides,
    });

  it("guarda un usuario y lo recupera por email con los mismos datos", async () => {
    const user = newUser({ countryDefault: "CO", mobilePhone: "+573001234567", locale: "en" });
    await repository.add(user);
    const found = await repository.findByEmail("  ANA@example.com ");
    expect(found?.toProps()).toEqual(user.toProps());
  });

  it("guarda y actualiza mustChangePassword (por defecto falso)", async () => {
    const plain = newUser({ email: "plain@example.com" });
    const flagged = newUser({ email: "flag@example.com", mustChangePassword: true });
    await repository.add(plain);
    await repository.add(flagged);
    expect((await repository.findByEmail("plain@example.com"))?.mustChangePassword).toBe(false);
    expect((await repository.findByEmail("flag@example.com"))?.mustChangePassword).toBe(true);

    await repository.update(flagged.changePassword("otro-hash"));

    const after = await repository.findByEmail("flag@example.com");
    expect(after?.mustChangePassword).toBe(false);
    expect(after?.passwordChangedAt).toBeInstanceOf(Date);
    expect((await repository.findByEmail("plain@example.com"))?.passwordChangedAt).toBeNull();
  });

  it("lo recupera por publicId", async () => {
    const user = newUser();
    await repository.add(user);
    const found = await repository.findByPublicId(user.publicId);
    expect(found?.email).toBe("ana@example.com");
  });

  it("devuelve null cuando no existe", async () => {
    expect(await repository.findByEmail("nadie@example.com")).toBeNull();
    expect(await repository.findByPublicId(randomUUID())).toBeNull();
  });

  it("devuelve null para un publicId con formato inválido", async () => {
    expect(await repository.findByPublicId("no-es-uuid")).toBeNull();
  });

  it("rechaza un email duplicado con el código EMAIL_ALREADY_EXISTS", async () => {
    await repository.add(newUser());
    await expect(repository.add(newUser())).rejects.toMatchObject({
      kind: "conflict",
      code: "EMAIL_ALREADY_EXISTS",
    });
  });

  it("update guarda los cambios y conserva la fecha de creación", async () => {
    const user = newUser();
    await repository.add(user);
    const later = new Date(user.createdAt.getTime() + 60_000);

    await repository.update(user.changePassword("otro-hash", () => later).deactivate(() => later));

    const found = await repository.findByPublicId(user.publicId);
    expect(found?.passwordHash).toBe("otro-hash");
    expect(found?.status).toBe("INACTIVE");
    expect(found?.updatedAt).toEqual(later);
    expect(found?.createdAt).toEqual(user.createdAt);
  });

  it("update falla con USER_NOT_FOUND si el usuario no existe", async () => {
    await expect(repository.update(newUser())).rejects.toMatchObject({
      kind: "not_found",
      code: "USER_NOT_FOUND",
    });
  });

  describe("list", () => {
    const query = (overrides: Partial<ListQuery> = {}): ListQuery => ({
      page: 1,
      pageSize: 20,
      sort: [{ field: "email", direction: "asc" }],
      q: undefined,
      filters: {},
      ...overrides,
    });
    const emails = (page: { items: { user: User }[] }) => page.items.map((item) => item.user.email);

    async function grantRole(user: User, name: string): Promise<void> {
      const role = await db.prisma.role.upsert({
        where: { nameKey: name.toLowerCase() },
        update: {},
        create: { name, nameKey: name.toLowerCase() },
      });
      await db.prisma.userRole.create({
        data: {
          user: { connect: { publicId: user.publicId } },
          role: { connect: { id: role.id } },
        },
      });
    }

    beforeEach(async () => {
      await db.prisma.userRole.deleteMany();
      await db.prisma.role.deleteMany({ where: { isSystem: false } });
    });

    it("pagina por correo, busca sin distinguir mayúsculas y devuelve el total", async () => {
      await repository.add(newUser({ email: "carla@example.com", firstName: "Carla" }));
      await repository.add(newUser({ email: "ana@example.com", firstName: "Ana" }));
      await repository.add(newUser({ email: "beto@example.com", lastName: "ANAYA" }));

      const first = await repository.list(query({ pageSize: 2 }));
      const second = await repository.list(query({ page: 2, pageSize: 2 }));
      const search = await repository.list(query({ q: "ana" }));

      expect(emails(first)).toEqual(["ana@example.com", "beto@example.com"]);
      expect(first.total).toBe(3);
      expect(emails(second)).toEqual(["carla@example.com"]);
      expect(emails(search)).toEqual(["ana@example.com", "beto@example.com"]);
      expect(search.total).toBe(2);
    });

    it("una página más allá del final devuelve la lista vacía y el total correcto", async () => {
      await repository.add(newUser({ email: "ana@example.com" }));

      const page = await repository.list(query({ page: 9 }));

      expect(page.items).toEqual([]);
      expect(page.total).toBe(1);
    });

    it("ordena por varios criterios y desempata de forma estable", async () => {
      await repository.add(newUser({ email: "b@example.com", firstName: "Ana", lastName: "Z" }));
      await repository.add(newUser({ email: "a@example.com", firstName: "Ana", lastName: "Y" }));
      await repository.add(newUser({ email: "c@example.com", firstName: "Beto", lastName: "X" }));

      const byName = await repository.list(
        query({
          sort: [
            { field: "firstName", direction: "desc" },
            { field: "lastName", direction: "asc" },
          ],
        }),
      );
      const tied = await repository.list(
        query({ sort: [{ field: "firstName", direction: "asc" }] }),
      );
      const again = await repository.list(
        query({ sort: [{ field: "firstName", direction: "asc" }] }),
      );

      expect(emails(byName)).toEqual(["c@example.com", "a@example.com", "b@example.com"]);
      expect(emails(tied)).toEqual(emails(again));
    });

    it("trata % y _ de la búsqueda como texto, no como comodines", async () => {
      await repository.add(newUser({ email: "ana@example.com" }));
      await repository.add(newUser({ email: "100%real@example.com" }));

      expect(emails(await repository.list(query({ q: "%" })))).toEqual(["100%real@example.com"]);
      expect(emails(await repository.list(query({ q: "_" })))).toEqual([]);
    });

    it("filtra por estado", async () => {
      const ana = newUser({ email: "ana@example.com" });
      await repository.add(ana);
      await repository.add(newUser({ email: "beto@example.com" }));
      await repository.update(ana.deactivate());

      expect(emails(await repository.list(query({ filters: { status: "INACTIVE" } })))).toEqual([
        "ana@example.com",
      ]);
      expect(emails(await repository.list(query({ filters: { status: "ACTIVE" } })))).toEqual([
        "beto@example.com",
      ]);
    });

    it("filtra por rango de fecha de alta, incluyendo los extremos", async () => {
      const old = User.create(
        { email: "vieja@example.com", passwordHash: "h", firstName: "V", lastName: "J" },
        { now: () => new Date("2026-01-10T12:00:00Z") },
      );
      const recent = User.create(
        { email: "reciente@example.com", passwordHash: "h", firstName: "R", lastName: "C" },
        { now: () => new Date("2026-03-10T12:00:00Z") },
      );
      await repository.add(old);
      await repository.add(recent);
      const range = (from?: string, to?: string) =>
        query({
          filters: {
            createdAt: {
              ...(from ? { from: new Date(from) } : {}),
              ...(to ? { to: new Date(to) } : {}),
            },
          },
        });

      expect(emails(await repository.list(range("2026-02-01T00:00:00Z")))).toEqual([
        "reciente@example.com",
      ]);
      expect(emails(await repository.list(range(undefined, "2026-02-01T00:00:00Z")))).toEqual([
        "vieja@example.com",
      ]);
      expect(
        emails(await repository.list(range("2026-01-10T12:00:00Z", "2026-01-10T12:00:00Z"))),
      ).toEqual(["vieja@example.com"]);
    });

    it("cada usuario trae los nombres de sus roles, y se filtra por rol sin distinguir mayúsculas", async () => {
      const ana = newUser({ email: "ana@example.com" });
      const beto = newUser({ email: "beto@example.com" });
      await repository.add(ana);
      await repository.add(beto);
      await grantRole(ana, "Ventas");
      await grantRole(ana, "Soporte");

      const all = await repository.list(query());
      const sales = await repository.list(query({ filters: { role: "VENTAS" } }));

      expect(all.items.map((item) => item.roles)).toEqual([["Soporte", "Ventas"], []]);
      expect(emails(sales)).toEqual(["ana@example.com"]);
      expect(sales.total).toBe(1);
    });

    it("combina búsqueda, filtros y paginación sin duplicar usuarios con varios roles", async () => {
      const ana = newUser({ email: "ana@example.com" });
      await repository.add(ana);
      await grantRole(ana, "Ventas");
      await grantRole(ana, "Soporte");

      const page = await repository.list(query({ q: "ana", filters: { status: "ACTIVE" } }));

      expect(page.total).toBe(1);
      expect(page.items).toHaveLength(1);
    });
  });

  describe("eventos de dominio", () => {
    let events: RecordingEventBus;
    let publishing: PrismaUserRepository;

    beforeEach(() => {
      events = new RecordingEventBus();
      publishing = new PrismaUserRepository(db.prisma, events);
    });

    it("add publica user.registered después de guardar al usuario", async () => {
      const user = newUser();

      await publishing.add(user);

      expect(events.published).toMatchObject([
        { name: "user.registered", userId: user.publicId, email: "ana@example.com" },
      ]);
      expect(user.pullEvents()).toEqual([]);
    });

    it("si el alta falla no se publica nada", async () => {
      await repository.add(newUser());

      await expect(publishing.add(newUser())).rejects.toMatchObject({
        code: "EMAIL_ALREADY_EXISTS",
      });

      expect(events.published).toEqual([]);
    });

    it("update publica los eventos de los cambios, en orden y una sola vez", async () => {
      const user = newUser();
      await repository.add(user);
      const stored = await repository.findByPublicId(user.publicId);
      const changed = stored?.changePassword("otro-hash").deactivate();
      if (!changed) throw new Error("el usuario debería existir");

      await publishing.update(changed);
      await publishing.update(changed);

      expect(events.names()).toEqual(["user.password_changed", "user.status_changed"]);
    });

    it("si update no encuentra al usuario no se publica nada", async () => {
      const ghost = User.restore(newUser().toProps()).deactivate();

      await expect(publishing.update(ghost)).rejects.toMatchObject({ code: "USER_NOT_FOUND" });

      expect(events.published).toEqual([]);
    });

    it("un usuario leído de la base no trae eventos pendientes", async () => {
      const user = newUser();
      await repository.add(user);

      expect((await repository.findByPublicId(user.publicId))?.pullEvents()).toEqual([]);
    });
  });
});
