import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { composeApp } from "../../../../src/composition.ts";
import { loadEnv } from "../../../../src/config/env.ts";
import { PrismaRoleRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-role.repository.ts";
import { PrismaUserRepository } from "../../../../src/contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

const PASSWORD = "una-clave-bastante-larga";
/** Una carrera no se pierde siempre: cada caso se repite. */
const ROUNDS = 15;

/**
 * Dos personas cambian cosas distintas de la misma cuenta o del mismo rol a la vez, por HTTP y con Postgres real. Guardar
 * solo lo que cambia: si se guardara todo lo leído, el segundo cambio desharía el primero.
 */
describe("cambios simultáneos de datos distintos (Postgres real)", () => {
  let db: TestDatabase;
  let app: ReturnType<typeof composeApp>["app"];
  let shutdown: () => Promise<void>;
  let admin: string;
  let member: string;

  beforeAll(async () => {
    db = await startTestDatabase();
    const env = loadEnv({
      NODE_ENV: "test",
      DATABASE_URL: db.url,
      JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-e2e",
      LOG_LEVEL: "silent",
    });
    const composed = composeApp(env);
    app = composed.app;
    shutdown = composed.shutdown;
    const root = { email: "root@example.com", password: PASSWORD };
    await composed.createSuperAdmin.execute({ ...root, firstName: "Root", lastName: "Admin" });
    admin = `Bearer ${(await request(app).post("/auth/login").send(root)).body.accessToken}`;
    const created = await send("post", "/users", {
      email: "luis@example.com",
      password: PASSWORD,
      firstName: "Luis",
      lastName: "Pérez",
    });
    expect(created.status).toBe(201);
    member = created.body.user.publicId;
  });

  afterAll(async () => {
    await shutdown?.();
    await db?.stop();
  });

  beforeEach(async () => {
    await db.prisma.user.updateMany({ data: { status: "ACTIVE" } });
  });

  const send = (method: "post" | "patch" | "put", path: string, body: object) =>
    request(app)[method](path).set("Authorization", admin).send(body);

  /** Repite `edit` sin parar, desde dos sitios, mientras se hace `change`. */
  async function during<T>(
    edit: (n: number) => PromiseLike<request.Response>,
    change: () => PromiseLike<T>,
  ): Promise<T> {
    let done = false;
    let n = 0;
    const editor = async () => {
      while (!done) expect((await edit(++n)).status).toBe(200);
    };
    const editors = [editor(), editor()];
    try {
      return await change();
    } finally {
      done = true;
      await Promise.all(editors);
    }
  }

  const editName = (n: number) =>
    send("patch", `/users/${member}`, { firstName: `Luis ${n % 2 ? "A" : "B"}` });
  const setStatus = (status: string) => send("patch", `/users/${member}/status`, { status });
  const stored = () => db.prisma.user.findUniqueOrThrow({ where: { publicId: member } });

  it("con dos lecturas de antes, cada cambio de la cuenta guarda solo lo suyo", async () => {
    const users = new PrismaUserRepository(db.prisma);
    const read = async () => (await users.findByPublicId(member))!;
    const [one, two, three] = [await read(), await read(), await read()];

    await users.update(one.deactivate());
    await users.update(two.updateProfile({ firstName: "Eva" }));
    await users.update(three.updateProfile({ lastName: "Ruiz" }));

    expect(await stored()).toMatchObject({
      status: "INACTIVE",
      firstName: "Eva",
      lastName: "Ruiz",
    });
  });

  it("con dos lecturas de antes, cada cambio del rol guarda solo lo suyo", async () => {
    const roles = new PrismaRoleRepository(db.prisma);
    const created = await send("post", "/roles", {
      name: "Dos lecturas",
      permissions: ["users:manage"],
    });
    const read = async () => (await roles.findByPublicId(created.body.role.publicId))!;
    const [one, two, three] = [await read(), await read(), await read()];

    await roles.update(one.update({ permissions: [] }));
    await roles.update(two.update({ name: "Otro nombre" }));
    await roles.update(three.update({ description: "Nueva" }));

    expect(await read()).toMatchObject({
      name: "Otro nombre",
      description: "Nueva",
      permissions: [],
    });
    // La clave de unicidad acompaña al nombre.
    expect((await roles.findByName("otro-nombre"))?.publicId).toBe(created.body.role.publicId);
  });

  it("editar el perfil no reactiva a quien se desactiva a la vez, ni al revés", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      for (const status of ["INACTIVE", "ACTIVE"]) {
        const res = await during(editName, () => setStatus(status));

        expect(res.status).toBe(200);
        expect((await stored()).status).toBe(status);
      }
    }
  });

  it("editar el perfil no devuelve la contraseña anterior a quien la cambia a la vez", async () => {
    let password = PASSWORD;
    const login = (value: string) =>
      request(app).post("/auth/login").send({ email: "luis@example.com", password: value });
    // Pocas rondas: los inicios de sesión tienen límite de intentos.
    for (let round = 0; round < 6; round++) {
      // Desde la segunda, entrar demuestra que la contraseña de la ronda anterior sigue puesta.
      const session = await login(password);
      expect(session.status).toBe(200);
      const next = `${PASSWORD}-${round}`;
      const res = await during(editName, () =>
        request(app)
          .post("/auth/password/change")
          .set("Authorization", `Bearer ${session.body.accessToken}`)
          .send({ currentPassword: password, newPassword: next }),
      );

      expect(res.status).toBe(200);
      expect(await stored()).toMatchObject({ mustChangePassword: false });
      password = next;
    }
    expect((await login(password)).status).toBe(200);
  });

  it("cambiar el nombre de un rol no devuelve los permisos que se quitan a la vez, ni al revés", async () => {
    const created = await send("post", "/roles", { name: "Rol", permissions: ["users:manage"] });
    const path = `/roles/${created.body.role.publicId}`;
    const current = async () =>
      (await request(app).get(path).set("Authorization", admin)).body.role;
    for (let round = 0; round < ROUNDS; round++) {
      const permissions = round % 2 ? ["users:manage"] : [];
      await during(
        (n) => send("patch", path, { name: `Rol ${n}` }),
        () => send("patch", path, { permissions }),
      );
      expect((await current()).permissions).toEqual(permissions);

      const name = `Final ${round}`;
      await during(
        (n) => send("patch", path, { permissions: n % 2 ? ["users:read"] : [] }),
        () => send("patch", path, { name }),
      );
      expect((await current()).name).toBe(name);
    }
  });
});
