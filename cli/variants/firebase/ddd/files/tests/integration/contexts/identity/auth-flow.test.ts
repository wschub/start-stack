import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeApp } from "../../../../src/composition.ts";
import { loadEnv } from "../../../../src/config/env.ts";
import { startTestDatabase, type TestDatabase } from "../../../helpers/postgres.ts";
import { FakeIdentityProvider } from "../../../helpers/session-fakes.ts";

const ORIGIN = "https://app.example.com";
const PASSWORD = "una-clave-bastante-larga";

describe("flujo de autenticación completo (Postgres real, identidad falsa)", () => {
  let db: TestDatabase;
  let app: ReturnType<typeof composeApp>["app"];
  let shutdown: () => Promise<void>;
  let createSuperAdmin: ReturnType<typeof composeApp>["createSuperAdmin"];
  const identity = new FakeIdentityProvider();

  beforeAll(async () => {
    db = await startTestDatabase();
    const env = loadEnv({
      NODE_ENV: "test",
      FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
      DATABASE_URL: db.url,
      CORS_ORIGINS: ORIGIN,
      LOG_LEVEL: "silent",
      // El registro nace cerrado: este flujo lo abre con el valor inicial de .env.
      PUBLIC_REGISTRATION: "true",
      SETTINGS_CACHE_TTL_SECONDS: "0",
    });
    const composed = composeApp(env, { identity });
    app = composed.app;
    shutdown = composed.shutdown;
    createSuperAdmin = composed.createSuperAdmin;
  });

  afterAll(async () => {
    await shutdown?.();
    await db?.stop();
  });

  const bearer = (uid: string) => `Bearer ${identity.tokenFor(uid)}`;

  it("/health/ready comprueba la base de datos real", async () => {
    const res = await request(app).get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ready", checks: [{ name: "database", status: "up" }] });
  });

  it("registro con el token de Firebase y perfil: guarda uid y proveedor, sin contraseña", async () => {
    identity.addAccount("uid-e2e", "e2e@example.com", "google.com");

    const unregistered = await request(app).get("/auth/me").set("Authorization", bearer("uid-e2e"));
    expect([unregistered.status, unregistered.body.code]).toEqual([401, "USER_NOT_REGISTERED"]);

    const register = await request(app)
      .post("/auth/register")
      .set("Authorization", bearer("uid-e2e"))
      .send({ firstName: "E2E", lastName: "Flow" });
    expect(register.status).toBe(201);

    const stored = await db.prisma.user.findUniqueOrThrow({ where: { email: "e2e@example.com" } });
    expect(stored).toMatchObject({ firebaseUid: "uid-e2e", authProvider: "google.com" });
    const me = await request(app).get("/auth/me").set("Authorization", bearer("uid-e2e"));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ roles: [], permissions: [] });
    const again = await request(app)
      .post("/auth/register")
      .set("Authorization", bearer("uid-e2e"))
      .send({ firstName: "E2E", lastName: "Flow" });
    expect([again.status, again.body.code]).toEqual([409, "EMAIL_ALREADY_EXISTS"]);
  });

  it("RBAC: el superadministrador crea roles y usuarios, y los claims y el estado llegan a la identidad", async () => {
    const created = await createSuperAdmin.execute({
      email: "root@example.com",
      password: PASSWORD,
      firstName: "Root",
      lastName: "Admin",
    });
    expect(created).toMatchObject({ created: true, linked: false });
    const rootUid = (
      await db.prisma.user.findUniqueOrThrow({ where: { email: "root@example.com" } })
    ).firebaseUid;
    const rootAuth = bearer(rootUid);
    expect(identity.accounts.get(rootUid)?.claims?.roles).toEqual(["SUPER_ADMIN"]);

    const rootMe = await request(app).get("/auth/me").set("Authorization", rootAuth);
    expect(rootMe.body.roles).toEqual(["SUPER_ADMIN"]);
    // Solo los permisos base: un módulo añadido con `start-stack add module` suma los suyos.
    const basePermissions = (rootMe.body.permissions as string[]).filter((permission) =>
      /^(roles|users):/.test(permission),
    );
    expect(basePermissions).toEqual([
      "roles:read",
      "roles:manage",
      "roles:assign",
      "users:read",
      "users:update",
      "users:manage",
    ]);

    // Alta por el superadministrador: sin contraseña conocida, con enlace de reset.
    const role = await request(app)
      .post("/roles")
      .set("Authorization", rootAuth)
      .send({ name: "Soporte", permissions: ["users:read"] });
    expect(role.status).toBe(201);
    const roleId: string = role.body.role.publicId;
    const member = await request(app)
      .post("/users")
      .set("Authorization", rootAuth)
      .send({
        email: "soporte@example.com",
        firstName: "So",
        lastName: "Porte",
        roleIds: [roleId],
      });
    expect(member.status).toBe(201);
    expect(member.body.passwordResetLink).toContain("soporte%40example.com");
    const memberId: string = member.body.user.publicId;
    const memberRow = await db.prisma.user.findUniqueOrThrow({ where: { publicId: memberId } });
    expect(identity.accounts.get(memberRow.firebaseUid)?.claims).toEqual({
      userId: memberId,
      roles: ["Soporte"],
    });

    // El permiso se aplica contra la base, no contra el token.
    const memberAuth = bearer(memberRow.firebaseUid);
    const allowed = await request(app).get("/users?q=soporte").set("Authorization", memberAuth);
    expect(allowed.status).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/users/${memberId}/status`)
          .set("Authorization", memberAuth)
          .send({ status: "INACTIVE" })
      ).status,
    ).toBe(403);

    // Renombrar el rol actualiza los claims de sus miembros.
    await request(app)
      .patch(`/roles/${roleId}`)
      .set("Authorization", rootAuth)
      .send({ name: "Atención" });
    expect(identity.accounts.get(memberRow.firebaseUid)?.claims?.roles).toEqual(["Atención"]);

    // Borrar el rol: el permiso desaparece al instante y el claim también.
    expect(
      (await request(app).delete(`/roles/${roleId}`).set("Authorization", rootAuth)).status,
    ).toBe(204);
    expect((await request(app).get("/users").set("Authorization", memberAuth)).status).toBe(403);
    expect(identity.accounts.get(memberRow.firebaseUid)?.claims?.roles).toEqual([]);

    // Desactivar: la base lo bloquea y la identidad se deshabilita y revoca sesiones.
    const off = await request(app)
      .patch(`/users/${memberId}/status`)
      .set("Authorization", rootAuth)
      .send({ status: "INACTIVE" });
    expect(off.body.user.status).toBe("INACTIVE");
    expect(identity.accounts.get(memberRow.firebaseUid)).toMatchObject({
      disabled: true,
      revocations: 1,
    });
    const blocked = await request(app).get("/auth/me").set("Authorization", memberAuth);
    expect([blocked.status, blocked.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);

    // La base dice ACTIVE y Firebase quedó deshabilitado (fallo al reactivar, o la consola): volver a pedir
    // ACTIVE lo repara, y si Firebase falla la API responde igual y lo deja para el siguiente intento.
    const activate = () =>
      request(app)
        .patch(`/users/${memberId}/status`)
        .set("Authorization", rootAuth)
        .send({ status: "ACTIVE" });
    expect((await activate()).status).toBe(200);
    await identity.setDisabled(memberRow.firebaseUid, true);
    identity.failNext.setDisabled = new Error("sin red");
    expect((await activate()).status).toBe(200);
    expect(identity.accounts.get(memberRow.firebaseUid)?.disabled).toBe(true);
    expect((await activate()).status).toBe(200);
    expect(identity.accounts.get(memberRow.firebaseUid)?.disabled).toBe(false);

    // Y el sistema nunca se queda sin superadministrador.
    const last = await request(app)
      .put(`/users/${rootMe.body.user.publicId}/roles`)
      .set("Authorization", rootAuth)
      .send({ roleIds: [] });
    expect([last.status, last.body.code]).toEqual([409, "LAST_SUPER_ADMIN"]);
  });

  it("contrato de listados y de usuarios (Postgres real, identidad falsa): alta, rol, orden, filtros, perfil y correo repetido", async () => {
    const rootUid = (
      await db.prisma.user.findUniqueOrThrow({ where: { email: "root@example.com" } })
    ).firebaseUid;
    const admin = bearer(rootUid);
    const role = await request(app)
      .post("/roles")
      .set("Authorization", admin)
      .send({ name: "Contabilidad", permissions: ["users:read"] });
    const roleId: string = role.body.role.publicId;

    const created = await request(app)
      .post("/users")
      .set("Authorization", admin)
      .send({
        email: "Nuevo.Contable@Example.com",
        firstName: "Nuevo",
        lastName: "Contable",
        roleIds: [roleId],
      });
    expect(created.status).toBe(201);
    expect(created.body.passwordResetLink).toContain("nuevo.contable%40example.com");
    const id: string = created.body.user.publicId;
    const duplicate = await request(app)
      .post("/users")
      .set("Authorization", admin)
      .send({ email: "nuevo.contable@example.com", firstName: "A", lastName: "B" });
    expect([duplicate.status, duplicate.body.code]).toEqual([409, "EMAIL_ALREADY_EXISTS"]);

    const byRole = await request(app)
      .get("/users?filter[role]=contabilidad&sort=createdAt:desc&pageSize=5")
      .set("Authorization", admin);
    expect(byRole.body.meta).toEqual({ page: 1, pageSize: 5, total: 1, totalPages: 1 });
    expect(byRole.body.data[0]).toMatchObject({
      email: "nuevo.contable@example.com",
      roles: ["Contabilidad"],
    });
    expect(
      (await request(app).get("/users?q=%25").set("Authorization", admin)).body.meta.total,
    ).toBe(0);

    // Editar el perfil no toca Firebase Auth: ni cuentas nuevas, ni revocaciones, ni deshabilitados.
    const accountsBefore = JSON.stringify([...identity.accounts.entries()]);
    const patched = await request(app)
      .patch(`/users/${id}`)
      .set("Authorization", admin)
      .send({ firstName: "Nuevecito", mobilePhone: "+573001234567" });
    expect(patched.body.user).toMatchObject({
      firstName: "Nuevecito",
      email: "nuevo.contable@example.com",
    });
    const immutable = await request(app)
      .patch(`/users/${id}`)
      .set("Authorization", admin)
      .send({ email: "otro@example.com" });
    expect(immutable.status).toBe(400);

    const memberUid = (await db.prisma.user.findUniqueOrThrow({ where: { publicId: id } }))
      .firebaseUid;
    const me = await request(app)
      .patch("/auth/me")
      .set("Authorization", bearer(memberUid))
      .send({ lastName: "Mayor" });
    expect(me.body.user.lastName).toBe("Mayor");
    expect(JSON.stringify([...identity.accounts.entries()])).toBe(accountsBefore);

    const roles = await request(app)
      .get("/roles?filter[isSystem]=false&q=conta")
      .set("Authorization", admin);
    expect(roles.body.data.map((item: { name: string }) => item.name)).toEqual(["Contabilidad"]);
  });

  it("un email repetido en la base se rechaza antes de crear nada en la identidad", async () => {
    const rootUid = (
      await db.prisma.user.findUniqueOrThrow({ where: { email: "root@example.com" } })
    ).firebaseUid;
    // La base ya tiene este email: el alta se rechaza antes de crear nada en la identidad.
    const before = identity.accounts.size;

    const res = await request(app)
      .post("/users")
      .set("Authorization", bearer(rootUid))
      .send({ email: "e2e@example.com", firstName: "X", lastName: "Y" });

    expect([res.status, res.body.code]).toEqual([409, "EMAIL_ALREADY_EXISTS"]);
    expect(identity.accounts.size).toBe(before);
  });

  it("rechaza al CORS desde un origen que no está en la lista", async () => {
    const res = await request(app)
      .options("/auth/register")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "POST");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
