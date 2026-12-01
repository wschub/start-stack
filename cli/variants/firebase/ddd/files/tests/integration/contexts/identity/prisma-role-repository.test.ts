import type { ListQuery } from "../../../../src/shared/pagination.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Role } from "../../../../src/contexts/identity/domain/aggregates/role.ts";
import { PrismaRoleRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-role.repository.ts";
import { User } from "../../../../src/contexts/identity/domain/aggregates/user.ts";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

const T0 = new Date("2026-11-15T10:00:00Z");
const T1 = new Date("2026-11-15T11:00:00Z");
const MISSING = "00000000-0000-4000-8000-00000000dead";

describe("PrismaRoleRepository (Postgres real)", () => {
  let db: TestDatabase;
  let roles: PrismaRoleRepository;
  let users: PrismaUserRepository;
  let ana: User;
  let luis: User;

  const newUser = (email: string) =>
    User.create({
      email,
      firebaseUid: `uid-${email}`,
      authProvider: "password",
      firstName: "Ana",
      lastName: "Gómez",
    });
  const newRole = (name: string, permissions: string[] = []) =>
    Role.create({ name, permissions }, { now: () => T0 });
  const superAdmin = async () => {
    const role = await roles.findByName("SUPER_ADMIN");
    if (!role) throw new Error("falta el rol de sistema");
    return role;
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    roles = new PrismaRoleRepository(db.prisma);
    users = new PrismaUserRepository(db.prisma);
  });

  afterAll(async () => {
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.user.deleteMany();
    await db.prisma.role.deleteMany({ where: { isSystem: false } });
    ana = newUser("ana@example.com");
    luis = newUser("luis@example.com");
    await users.add(ana);
    await users.add(luis);
  });

  it("la migración deja creado el rol de sistema SUPER_ADMIN, sin permisos guardados", async () => {
    const role = await superAdmin();

    expect(role.isSuperAdmin()).toBe(true);
    expect(role.isSystem).toBe(true);
    expect(role.permissions).toEqual([]);
    expect(role.publicId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await roles.findByName(" super-admin "))?.publicId).toBe(role.publicId);
  });

  it("guarda un rol y lo recupera por id y por nombre con los mismos datos", async () => {
    const role = Role.create(
      { name: "Jefe de ventas", description: "Equipo", permissions: ["users:read", "roles:read"] },
      { now: () => T0 },
    );
    await roles.add(role);

    expect((await roles.findByPublicId(role.publicId))?.toProps()).toEqual(role.toProps());
    expect((await roles.findByName("JEFE-DE-VENTAS"))?.publicId).toBe(role.publicId);
  });

  it("devuelve null para un id inexistente o con formato inválido", async () => {
    expect(await roles.findByPublicId(MISSING)).toBeNull();
    expect(await roles.findByPublicId("no-es-uuid")).toBeNull();
    expect(await roles.findByName("No existe")).toBeNull();
  });

  it("rechaza un nombre repetido, aunque cambie la forma de escribirlo", async () => {
    await roles.add(newRole("Jefe de ventas"));

    await expect(roles.add(newRole("jefe_de_ventas"))).rejects.toMatchObject({
      kind: "conflict",
      code: "ROLE_NAME_TAKEN",
    });
  });

  it("update sustituye nombre, descripción y permisos", async () => {
    const role = newRole("Soporte", ["users:read", "roles:read"]);
    await roles.add(role);

    const updated = role.update({ name: "Soporte N2", permissions: ["users:update"] }, () => T1);
    await roles.update(updated);

    expect((await roles.findByPublicId(role.publicId))?.toProps()).toEqual(updated.toProps());
    expect(await db.prisma.rolePermission.count()).toBe(1);
  });

  it("update falla si el nombre ya es de otro rol o si el rol no existe", async () => {
    const soporte = newRole("Soporte");
    await roles.add(soporte);
    await roles.add(newRole("Ventas"));

    await expect(roles.update(soporte.update({ name: "ventas" }))).rejects.toMatchObject({
      code: "ROLE_NAME_TAKEN",
    });
    await expect(roles.update(newRole("Fantasma"))).rejects.toMatchObject({
      kind: "not_found",
      code: "ROLE_NOT_FOUND",
    });
  });

  it("list devuelve primero los roles de sistema y después el resto por nombre", async () => {
    await roles.add(newRole("Ventas"));
    await roles.add(newRole("Compras"));

    expect((await roles.list()).map((role) => role.name)).toEqual([
      "SUPER_ADMIN",
      "Compras",
      "Ventas",
    ]);
  });

  it("setUserRoles sustituye los roles del usuario y findByUser los devuelve", async () => {
    const soporte = newRole("Soporte", ["users:read"]);
    const ventas = newRole("Ventas");
    await roles.add(soporte);
    await roles.add(ventas);
    const system = await superAdmin();

    await roles.setUserRoles(ana.publicId, [soporte.publicId, system.publicId]);
    expect((await roles.findByUser(ana.publicId)).map((role) => role.name)).toEqual([
      "SUPER_ADMIN",
      "Soporte",
    ]);

    await roles.setUserRoles(ana.publicId, [ventas.publicId, MISSING, "no-es-uuid"]);
    expect((await roles.findByUser(ana.publicId)).map((role) => role.name)).toEqual(["Ventas"]);
    expect(await roles.findByUser(luis.publicId)).toEqual([]);

    await roles.setUserRoles(ana.publicId, []);
    expect(await roles.findByUser(ana.publicId)).toEqual([]);
  });

  it("setUserRoles falla con USER_NOT_FOUND si el usuario no existe", async () => {
    await expect(roles.setUserRoles(MISSING, [])).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
    });
  });

  it("remove borra el rol, sus permisos y sus asignaciones, pero no a los usuarios", async () => {
    const soporte = newRole("Soporte", ["users:read"]);
    await roles.add(soporte);
    await roles.setUserRoles(ana.publicId, [soporte.publicId]);

    await roles.remove(soporte.publicId);

    expect(await roles.findByPublicId(soporte.publicId)).toBeNull();
    expect(await roles.findByUser(ana.publicId)).toEqual([]);
    expect(await db.prisma.rolePermission.count()).toBe(0);
    expect(await users.findByPublicId(ana.publicId)).not.toBeNull();
  });

  it("countActiveUsersWithRole cuenta solo a los usuarios activos", async () => {
    const system = await superAdmin();
    await roles.setUserRoles(ana.publicId, [system.publicId]);
    await roles.setUserRoles(luis.publicId, [system.publicId]);
    expect(await roles.countActiveUsersWithRole(system.publicId)).toBe(2);

    await users.update(luis.deactivate());

    expect(await roles.countActiveUsersWithRole(system.publicId)).toBe(1);
  });

  it("countUsers cuenta a todos los usuarios del rol (activos o no) y da 0 al que no tiene", async () => {
    const system = await superAdmin();
    const soporte = newRole("Soporte");
    await roles.add(soporte);
    await roles.setUserRoles(ana.publicId, [system.publicId, soporte.publicId]);
    await roles.setUserRoles(luis.publicId, [system.publicId]);
    await users.update(luis.deactivate());

    const counts = await roles.countUsers([system.publicId, soporte.publicId, MISSING, "no-uuid"]);

    expect(Object.fromEntries(counts)).toEqual({
      [system.publicId]: 2,
      [soporte.publicId]: 1,
      [MISSING]: 0,
      "no-uuid": 0,
    });
    expect((await roles.countUsers([])).size).toBe(0);
  });

  it("al borrar un usuario se borran sus asignaciones de roles", async () => {
    const system = await superAdmin();
    await roles.setUserRoles(ana.publicId, [system.publicId]);

    await db.prisma.user.delete({ where: { publicId: ana.publicId } });

    expect(await db.prisma.userRole.count()).toBe(0);
    expect(await roles.findByName("SUPER_ADMIN")).not.toBeNull();
  });

  describe("search", () => {
    const query = (overrides: Partial<ListQuery> = {}): ListQuery => ({
      page: 1,
      pageSize: 20,
      sort: [
        { field: "isSystem", direction: "desc" },
        { field: "name", direction: "asc" },
      ],
      q: undefined,
      filters: {},
      ...overrides,
    });
    const names = (page: { items: Role[] }) => page.items.map((role) => role.name);

    it("va primero el rol de sistema y luego los demás por nombre, con el total", async () => {
      await roles.add(newRole("Ventas"));
      await roles.add(newRole("Atención"));

      const page = await roles.search(query());

      expect(names(page)).toEqual(["SUPER_ADMIN", "Atención", "Ventas"]);
      expect(page.total).toBe(3);
    });

    it("pagina y una página más allá del final queda vacía con el total correcto", async () => {
      await roles.add(newRole("Ventas"));
      await roles.add(newRole("Atención"));

      expect(names(await roles.search(query({ page: 2, pageSize: 2 })))).toEqual(["Ventas"]);
      const beyond = await roles.search(query({ page: 9, pageSize: 2 }));
      expect([beyond.items, beyond.total]).toEqual([[], 3]);
    });

    it("busca en nombre y descripción, trata % y _ como texto y filtra por isSystem", async () => {
      await roles.add(
        Role.create({ name: "Ventas", description: "Equipo 100%" }, { now: () => T0 }),
      );
      await roles.add(newRole("Atención"));

      expect(names(await roles.search(query({ q: "aten" })))).toEqual(["Atención"]);
      expect(names(await roles.search(query({ q: "100%" })))).toEqual(["Ventas"]);
      expect(names(await roles.search(query({ q: "%" })))).toEqual(["Ventas"]);
      // "_" es un guion bajo literal: solo lo tiene SUPER_ADMIN (como comodín coincidiría con todos).
      expect(names(await roles.search(query({ q: "_" })))).toEqual(["SUPER_ADMIN"]);
      expect(names(await roles.search(query({ filters: { isSystem: true } })))).toEqual([
        "SUPER_ADMIN",
      ]);
      expect(names(await roles.search(query({ filters: { isSystem: false } })))).toEqual([
        "Atención",
        "Ventas",
      ]);
    });

    it("ordena por varios criterios con desempate estable", async () => {
      await roles.add(newRole("Ventas"));
      await roles.add(newRole("Atención"));

      const page = await roles.search(query({ sort: [{ field: "name", direction: "desc" }] }));

      expect(names(page)).toEqual(["Ventas", "SUPER_ADMIN", "Atención"]);
    });
  });
});
