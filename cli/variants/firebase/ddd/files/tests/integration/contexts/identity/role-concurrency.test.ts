import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { composeApp } from "../../../../src/composition.ts";
import { loadEnv } from "../../../../src/config/env.ts";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";
import { FakeIdentityProvider } from "../../../helpers/session-fakes.ts";

const PASSWORD = "una-clave-bastante-larga";
/** Una carrera no se pierde siempre: cada caso se repite. */
const ROUNDS = 15;

interface Person {
  id: string;
  auth: string;
}

/**
 * Cambios de roles y de estado a la vez, por HTTP y con Postgres real. Dos reglas: siempre queda un superadministrador
 * activo, y ninguna combinación da un 500.
 */
describe("roles y estado: cambios simultáneos (Postgres real)", () => {
  let db: TestDatabase;
  let app: ReturnType<typeof composeApp>["app"];
  let shutdown: () => Promise<void>;
  let superAdmin: string;
  let ana: Person;
  let bob: Person;
  const identity = new FakeIdentityProvider();

  beforeAll(async () => {
    db = await startTestDatabase();
    const env = loadEnv({
      NODE_ENV: "test",
      DATABASE_URL: db.url,
      FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
      LOG_LEVEL: "silent",
    });
    const composed = composeApp(env, { identity });
    app = composed.app;
    shutdown = composed.shutdown;
    const person = async (email: string): Promise<Person> => {
      await composed.createSuperAdmin.execute({
        email,
        password: PASSWORD,
        firstName: "Super",
        lastName: "Admin",
      });
      const row = await db.prisma.user.findUniqueOrThrow({ where: { email } });
      return { id: row.publicId, auth: `Bearer ${identity.tokenFor(row.firebaseUid)}` };
    };
    ana = await person("ana@example.com");
    bob = await person("bob@example.com");
    superAdmin = (await db.prisma.role.findFirstOrThrow({ where: { isSystem: true } })).publicId;
  });

  afterAll(async () => {
    await shutdown?.();
    await db?.stop();
  });

  /** Ana y Bob, activos y superadministradores. */
  const reset = async () => {
    await db.prisma.user.updateMany({ data: { status: "ACTIVE" } });
    await db.prisma.role.deleteMany({ where: { isSystem: false } });
    const role = await db.prisma.role.findFirstOrThrow({ where: { isSystem: true } });
    for (const { id: userId } of await db.prisma.user.findMany()) {
      const key = { userId, roleId: role.id };
      await db.prisma.userRole.upsert({ where: { userId_roleId: key }, create: key, update: {} });
    }
  };
  beforeEach(reset);

  const setRoles = (by: Person, of: Person, roleIds: string[]) =>
    request(app).put(`/users/${of.id}/roles`).set("Authorization", by.auth).send({ roleIds });
  const deactivate = (by: Person, of: Person) =>
    request(app)
      .patch(`/users/${of.id}/status`)
      .set("Authorization", by.auth)
      .send({ status: "INACTIVE" });
  const newRole = async (name: string, permissions: string[] = []) => {
    const res = await request(app)
      .post("/roles")
      .set("Authorization", ana.auth)
      .send({ name, permissions });
    expect(res.status).toBe(201);
    return res.body.role.publicId as string;
  };
  const activeSuperAdmins = () =>
    db.prisma.user.count({
      where: { status: "ACTIVE", roles: { some: { role: { publicId: superAdmin } } } },
    });
  const rolesOf = async (person: Person) => {
    const rows = await db.prisma.role.findMany({
      where: { users: { some: { user: { publicId: person.id } } } },
    });
    return rows.map((role) => role.publicId).sort();
  };

  it.each([
    ["se quitan el rol", () => [setRoles(ana, bob, []), setRoles(bob, ana, [])]],
    ["se desactivan", () => [deactivate(ana, bob), deactivate(bob, ana)]],
    ["uno quita el rol y el otro desactiva", () => [setRoles(ana, bob, []), deactivate(bob, ana)]],
  ])("dos superadministradores a la vez: %s, y siempre queda uno", async (_name, both) => {
    for (let round = 0; round < ROUNDS; round++) {
      await reset();
      const results = await Promise.all(both());

      expect(await activeSuperAdmins()).toBe(1);
      const [done, refused] = results.sort((a, b) => a.status - b.status);
      expect(done?.status).toBe(200);
      // 409 si compiten; 401 o 403 si el otro cambio ya se había guardado cuando se comprobó quién pide.
      expect([401, 403, 409]).toContain(refused?.status);
      if (refused?.status === 409) expect(refused.body.code).toBe("LAST_SUPER_ADMIN");
    }
  });

  it("varios cambios de roles de la misma persona: todos responden 200 y queda uno entero, sin mezclas", async () => {
    const [uno, dos, tres] = [await newRole("Uno"), await newRole("Dos"), await newRole("Tres")];
    const options = [[], [uno], [uno, dos], [dos, tres], [superAdmin], [superAdmin, tres]];
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.all(
        [...options, ...options].map((roleIds) => setRoles(ana, bob, roleIds)),
      );

      expect(results.map((res) => res.status)).toEqual(results.map(() => 200));
      expect(options.map((option) => [...option].sort())).toContainEqual(await rolesOf(bob));
    }
  });

  it("asignar un rol mientras se borra: ningún 500 y el rol desaparece", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const role = await newRole(`Efímero ${round}`);
      const remove = request(app).delete(`/roles/${role}`).set("Authorization", ana.auth);
      const [removed, ...assigned] = await Promise.all([
        remove,
        ...[1, 2, 3, 4].map(() => setRoles(ana, bob, [superAdmin, role])),
      ]);

      expect(removed.status).toBe(204);
      // 400: el rol ya no existía al comprobarlo.
      for (const res of assigned) expect([200, 400]).toContain(res.status);
      expect(await rolesOf(bob)).toEqual([superAdmin]);
    }
  });

  it("editar un rol varias veces a la vez: todos responden 200 y quedan los permisos de uno", async () => {
    const role = await newRole("Editable");
    const options = [[], ["users:read"], ["users:read", "roles:read"], ["roles:read"]];
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.all(
        [...options, ...options].map((permissions) =>
          request(app).patch(`/roles/${role}`).set("Authorization", ana.auth).send({ permissions }),
        ),
      );

      expect(results.map((res) => res.status)).toEqual(results.map(() => 200));
      const rows = await db.prisma.rolePermission.findMany({ where: { role: { publicId: role } } });
      expect(options.map((option) => [...option].sort())).toContainEqual(
        rows.map((row) => row.permission).sort(),
      );
    }
  });

  it("editar un rol mientras se borra: ningún 500", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const role = await newRole(`Breve ${round}`, ["users:read"]);
      const [removed, ...edited] = await Promise.all([
        request(app).delete(`/roles/${role}`).set("Authorization", ana.auth),
        ...[1, 2, 3].map(() =>
          request(app)
            .patch(`/roles/${role}`)
            .set("Authorization", ana.auth)
            .send({ permissions: ["roles:read"] }),
        ),
      ]);

      expect(removed.status).toBe(204);
      for (const res of edited) expect([200, 404]).toContain(res.status);
      expect(await db.prisma.role.count({ where: { publicId: role } })).toBe(0);
    }
  });

  it("el rol que sostiene al último superadministrador no se edita ni se borra, tampoco a la vez", async () => {
    await db.prisma.user.updateMany({
      where: { publicId: bob.id },
      data: { status: "INACTIVE" },
    });
    const edit = (body: object) =>
      request(app).patch(`/roles/${superAdmin}`).set("Authorization", ana.auth).send(body);
    const results = await Promise.all([
      edit({ permissions: [] }),
      edit({ name: "Otro" }),
      request(app).delete(`/roles/${superAdmin}`).set("Authorization", ana.auth),
      setRoles(ana, ana, []),
    ]);

    expect(results.map((res) => [res.status, res.body.code])).toEqual([
      [403, "SYSTEM_ROLE_IMMUTABLE"],
      [403, "SYSTEM_ROLE_IMMUTABLE"],
      [403, "SYSTEM_ROLE_IMMUTABLE"],
      [409, "LAST_SUPER_ADMIN"],
    ]);
    expect(await activeSuperAdmins()).toBe(1);
  });

  it("guardar como inactivo al último superadministrador se rechaza; a quien ya lo estaba, no", async () => {
    const users = new PrismaUserRepository(db.prisma);
    const [last, other] = [await users.findByPublicId(ana.id), await users.findByPublicId(bob.id)];
    await users.update(other!.deactivate());

    await expect(users.update(last!.deactivate())).rejects.toMatchObject({
      code: "LAST_SUPER_ADMIN",
    });
    expect(await activeSuperAdmins()).toBe(1);
    await users.update(other!.deactivate());
    expect(await setRoles(ana, bob, []).then((res) => res.status)).toBe(200);
  });
});
