import request from "supertest";
import { describe, expect, it } from "vitest";
import { bearerFor, makeUser } from "../helpers/identity.ts";
import { createApp } from "../../src/app.ts";
import { GetUserAccess } from "../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { Role } from "../../src/contexts/identity/domain/aggregates/role.ts";
import {
  authenticatedUser,
  requireAuth,
} from "../../src/contexts/identity/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/contexts/identity/presentation/middlewares/require-permission.ts";
import { SettingViewBuilder } from "../../src/contexts/settings/application/services/setting-view.ts";
import { ListSettings } from "../../src/contexts/settings/application/queries/list-settings.query.ts";
import { ResetSetting } from "../../src/contexts/settings/application/commands/reset-setting.command.ts";
import { UpdateSetting } from "../../src/contexts/settings/application/commands/update-setting.command.ts";
import { createSettingsRouter } from "../../src/contexts/settings/presentation/routes/settings.routes.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../helpers/role-fakes.ts";
import { testSettings } from "../helpers/settings-fakes.ts";
import { FakeAccessTokenService } from "../helpers/session-fakes.ts";

function build(options: { env?: boolean } = {}) {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const ts = testSettings({
    roles,
    users,
    ...(options.env === undefined ? {} : { env: options.env }),
  });
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const authenticate = requireAuth({ accessTokens: new FakeAccessTokenService(), users });
  const authorize = createPermissionGuard({ registry, getUserAccess });
  const views = new SettingViewBuilder({ inspectors: ts.inspectors });
  const settingsRouter = createSettingsRouter({
    authenticate,
    authorize,
    currentUserId: (res) => authenticatedUser(res).publicId,
    listSettings: new ListSettings({ settings: ts.service, views }),
    updateSetting: new UpdateSetting({
      settings: ts.service,
      registry: ts.registry,
      inspectors: ts.inspectors,
      views,
    }),
    resetSetting: new ResetSetting({ settings: ts.service, views }),
  });
  const app = createApp({ routers: [settingsRouter] });

  const userWith = async (email: string, permissions: string[] | "SUPER_ADMIN") => {
    const user = makeUser({ email });
    await users.add(user);
    if (permissions === "SUPER_ADMIN") {
      await roles.setUserRoles(user.publicId, [SUPER_ADMIN_ID]);
    } else if (permissions.length > 0) {
      const role = Role.create({ name: `Rol de ${email.split("@")[0]}`, permissions });
      await roles.add(role);
      await roles.setUserRoles(user.publicId, [role.publicId]);
    }
    return { user, auth: bearerFor(user) };
  };
  return { app, users, roles, ts, userWith };
}

describe("permisos de los ajustes", () => {
  it("sin sesión: 401; sin permiso: 403; con settings:read lista; con settings:manage cambia", async () => {
    const { app, userWith } = build();
    const reader = await userWith("lector@example.com", ["settings:read"]);
    const none = await userWith("nadie@example.com", ["users:read"]);

    expect((await request(app).get("/settings")).status).toBe(401);
    expect((await request(app).get("/settings").set("Authorization", none.auth)).status).toBe(403);
    expect((await request(app).get("/settings").set("Authorization", reader.auth)).status).toBe(
      200,
    );
    const patch = await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", reader.auth)
      .send({ value: true });
    expect([patch.status, patch.body.code]).toEqual([403, "PERMISSION_DENIED"]);
    const del = await request(app)
      .delete("/settings/public_registration")
      .set("Authorization", reader.auth);
    expect(del.status).toBe(403);
  });

  it("el superadmin recibe settings:read y settings:manage sin que nadie se los asigne", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    expect((await request(app).get("/settings").set("Authorization", root.auth)).status).toBe(200);
    const patch = await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: true });
    expect(patch.status).toBe(200);
  });
});

describe("GET /settings", () => {
  it("devuelve { data } con etiqueta, descripción, origen y el catálogo completo", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const res = await request(app).get("/settings").set("Authorization", root.auth);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.data.map((s: { key: string }) => s.key)).toEqual([
      "public_registration",
      "default_registration_role",
    ]);
    expect(res.body.data[0]).toMatchObject({
      type: "boolean",
      value: false,
      default: false,
      source: "default",
      group: "registration",
      envVar: "PUBLIC_REGISTRATION",
      updatedBy: null,
    });
  });

  it("las etiquetas siguen Accept-Language", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const es = await request(app)
      .get("/settings")
      .set("Authorization", root.auth)
      .set("Accept-Language", "es");
    const en = await request(app)
      .get("/settings")
      .set("Authorization", root.auth)
      .set("Accept-Language", "en");

    expect(es.body.data[0].label).toBe("Registro público");
    expect(en.body.data[0].label).toBe("Public registration");
  });

  it("el origen refleja .env como valor inicial", async () => {
    const { app, userWith } = build({ env: true });
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const res = await request(app).get("/settings").set("Authorization", root.auth);

    expect(res.body.data[0]).toMatchObject({ value: true, source: "env" });
  });
});

describe("PATCH /settings/:key y DELETE", () => {
  it("cambia el valor, devuelve el ajuste con origen db y quién lo cambió", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const res = await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: true });

    expect(res.status).toBe(200);
    expect(res.body.setting).toMatchObject({
      key: "public_registration",
      value: true,
      source: "db",
      updatedBy: { publicId: root.user.publicId, email: "root@example.com" },
    });
    const list = await request(app).get("/settings").set("Authorization", root.auth);
    expect(list.body.data[0]).toMatchObject({ value: true, source: "db" });
  });

  it("clave desconocida: 404 SETTING_NOT_FOUND, traducido", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const res = await request(app)
      .patch("/settings/nope")
      .set("Authorization", root.auth)
      .set("Accept-Language", "es")
      .send({ value: true });

    expect([res.status, res.body.code, res.body.detail]).toEqual([
      404,
      "SETTING_NOT_FOUND",
      "No se encontró el ajuste.",
    ]);
  });

  it("valor inválido: 400 con errors[{field:'value', code}]", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");

    const res = await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: "sí" });

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: "value", code: "INVALID_SETTING_VALUE" }]);
  });

  it("sin value, o con campos de más: 400", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    const send = (body: object) =>
      request(app)
        .patch("/settings/public_registration")
        .set("Authorization", root.auth)
        .send(body);

    expect((await send({})).status).toBe(400);
    expect((await send({ value: true, extra: 1 })).status).toBe(400);
  });

  it("rol por defecto: UNKNOWN_ROLE, SYSTEM_ROLE_NOT_ALLOWED y ROLE_NOT_READ_ONLY en errors[]", async () => {
    const { app, userWith, roles } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    const editor = Role.create({ name: "Editor", permissions: ["users:update"] });
    await roles.add(editor);
    const put = (value: unknown) =>
      request(app)
        .patch("/settings/default_registration_role")
        .set("Authorization", root.auth)
        .send({ value });

    const unknown = await put("00000000-0000-4000-8000-00000000dead");
    const system = await put(SUPER_ADMIN_ID);
    const write = await put(editor.publicId);

    expect(unknown.body.errors).toEqual([{ field: "value", code: "UNKNOWN_ROLE" }]);
    expect(system.body.errors).toEqual([{ field: "value", code: "SYSTEM_ROLE_NOT_ALLOWED" }]);
    expect(write.body.errors).toEqual([{ field: "value", code: "ROLE_NOT_READ_ONLY" }]);
    expect(write.body.code).toBe("VALIDATION_ERROR");
  });

  it("DELETE restablece: vuelve a .env o al default y devuelve el ajuste", async () => {
    const { app, userWith } = build({ env: true });
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: false });

    const res = await request(app)
      .delete("/settings/public_registration")
      .set("Authorization", root.auth);

    expect(res.status).toBe(200);
    expect(res.body.setting).toMatchObject({ value: true, source: "env" });
    expect(
      (await request(app).delete("/settings/nope").set("Authorization", root.auth)).status,
    ).toBe(404);
  });
});
