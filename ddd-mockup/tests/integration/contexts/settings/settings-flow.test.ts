import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeTestApp, registerAccount, superAdminAuth } from "../../../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";

/**
 * Ajustes de punta a punta: Postgres real, composición real, sin PUBLIC_REGISTRATION en el entorno.
 * Solo usa los helpers de identidad, así que es el mismo archivo en las dos variantes de autenticación.
 */
describe("ajustes de la aplicación (Postgres real)", () => {
  let db: TestDatabase;
  let composed: ReturnType<typeof composeTestApp>;
  let admin: string;

  beforeAll(async () => {
    db = await startTestDatabase();
    composed = composeTestApp(db.url, { SETTINGS_CACHE_TTL_SECONDS: "0" });
    admin = await superAdminAuth(composed, db);
  });

  afterAll(async () => {
    await composed?.shutdown();
    await db?.stop();
  });

  const api = () => request(composed.app);
  const register = (email: string) => registerAccount(composed, email);

  it("sin PUBLIC_REGISTRATION el registro nace cerrado y /auth/config lo dice", async () => {
    expect((await register("a@example.com")).response.body.code).toBe("REGISTRATION_DISABLED");
    expect((await api().get("/auth/config")).body.publicRegistration).toBe(false);
    const list = await api().get("/settings").set("Authorization", admin);
    expect(list.body.data[0]).toMatchObject({
      key: "public_registration",
      value: false,
      source: "default",
    });
  });

  it("el superadmin lo abre: persiste en app_settings con quién, y el registro funciona", async () => {
    const patch = await api()
      .patch("/settings/public_registration")
      .set("Authorization", admin)
      .send({ value: true });

    expect(patch.status).toBe(200);
    expect(patch.body.setting).toMatchObject({ value: true, source: "db" });
    expect(patch.body.setting.updatedBy.email).toBe("root@example.com");
    const row = await db.prisma.appSetting.findUnique({ where: { key: "public_registration" } });
    expect(row?.value).toBe(true);
    expect((await register("b@example.com")).response.status).toBe(201);
  });

  it("un rol por defecto de solo lectura se asigna al registrarse; uno editable, no se puede elegir", async () => {
    const reader = await api()
      .post("/roles")
      .set("Authorization", admin)
      .send({ name: "Lector", permissions: ["users:read"] });
    const editor = await api()
      .post("/roles")
      .set("Authorization", admin)
      .send({ name: "Editor", permissions: ["users:update"] });
    const set = (id: string) =>
      api()
        .patch("/settings/default_registration_role")
        .set("Authorization", admin)
        .send({ value: id });

    const rejected = await set(editor.body.role.publicId);
    expect(rejected.body.errors).toEqual([{ field: "value", code: "ROLE_NOT_READ_ONLY" }]);
    expect((await set(reader.body.role.publicId)).status).toBe(200);

    const created = await register("c@example.com");
    const me = await api()
      .get("/auth/me")
      .set("Authorization", created.auth ?? "");
    expect(created.response.status).toBe(201);
    expect(me.body.roles).toEqual(["Lector"]);
    expect(me.body.permissions).toEqual(["users:read"]);
  });

  it("borrar el rol por defecto deja el ajuste con aviso y el registro sigue sin rol", async () => {
    const list = await api().get("/settings").set("Authorization", admin);
    const roleId: string = list.body.data[1].value;
    await api().delete(`/roles/${roleId}`).set("Authorization", admin);

    const after = await api().get("/settings").set("Authorization", admin);
    const created = await register("d@example.com");
    const me = await api()
      .get("/auth/me")
      .set("Authorization", created.auth ?? "");

    expect(after.body.data[1]).toMatchObject({ warning: "UNKNOWN_ROLE", valueLabel: null });
    expect(created.response.status).toBe(201);
    expect(me.body.roles).toEqual([]);
  });

  it("restablecer borra la fila y vuelve a cerrar el registro", async () => {
    const reset = await api().delete("/settings/public_registration").set("Authorization", admin);

    expect(reset.body.setting).toMatchObject({ value: false, source: "default" });
    expect(
      await db.prisma.appSetting.findUnique({ where: { key: "public_registration" } }),
    ).toBeNull();
    expect((await register("e@example.com")).response.status).toBe(404);
  });
});
