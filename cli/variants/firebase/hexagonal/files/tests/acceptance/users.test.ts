import pino, { type Logger } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { GetUserAccess } from "../../src/modules/auth/application/use-cases/get-user-access.use-case.ts";
import { ProtectSuperAdmins } from "../../src/modules/auth/application/use-cases/protect-super-admins.use-case.ts";
import { Role } from "../../src/modules/auth/domain/entities/role.ts";
import {
  authenticatedUser,
  requireAuth,
} from "../../src/modules/auth/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/modules/auth/presentation/middlewares/require-permission.ts";
import { ChangeUserStatus } from "../../src/modules/users/application/use-cases/change-user-status.use-case.ts";
import { CreateUserAsAdmin } from "../../src/modules/auth/application/use-cases/create-user-as-admin.use-case.ts";
import { SyncRoleClaims } from "../../src/modules/auth/application/use-cases/sync-role-claims.use-case.ts";
import { UpdateUserProfile } from "../../src/modules/users/application/use-cases/update-user-profile.use-case.ts";
import { GetUser } from "../../src/modules/users/application/use-cases/get-user.use-case.ts";
import { ListUsers } from "../../src/modules/users/application/use-cases/list-users.use-case.ts";
import { User } from "../../src/modules/users/domain/entities/user.entity.ts";
import { createUsersRouter } from "../../src/modules/users/presentation/routes/users.routes.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID, testRegistry } from "../helpers/role-fakes.ts";
import { FakeAccessTokenService, FakeIdentityProvider } from "../helpers/session-fakes.ts";

const MISSING = "00000000-0000-4000-8000-00000000dead";

async function build(logger?: Logger) {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const identity = new FakeIdentityProvider();
  const claims = new SyncRoleClaims({ users, roles, identity, onError: () => undefined });
  const router = createUsersRouter({
    authenticate: requireAuth({ accessTokens: new FakeAccessTokenService(), users }),
    authorize: createPermissionGuard({ registry, getUserAccess }),
    currentUserId: (res) => authenticatedUser(res).publicId,
    listUsers: new ListUsers({ users }),
    getUser: new GetUser({ users }),
    changeUserStatus: new ChangeUserStatus({
      users,
      guard: new ProtectSuperAdmins({ getUserAccess }),
    }),
    updateUserProfile: new UpdateUserProfile({ users }),
    createUserAsAdmin: new CreateUserAsAdmin({ users, roles, identity, getUserAccess, claims }),
  });

  const userWith = async (email: string, permissions: string[] | "SUPER_ADMIN") => {
    const user = User.create({
      email,
      firebaseUid: `uid-${email}`,
      authProvider: "password",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(user);
    if (permissions === "SUPER_ADMIN") {
      await roles.setUserRoles(user.publicId, [SUPER_ADMIN_ID]);
    } else if (permissions.length > 0) {
      const role = Role.create({ name: `Rol de ${email.split("@")[0]}`, permissions });
      await roles.add(role);
      await roles.setUserRoles(user.publicId, [role.publicId]);
    }
    return { user, auth: `Bearer access:${user.firebaseUid}` };
  };

  const root = await userWith("root@example.com", "SUPER_ADMIN");
  return { app: createApp({ logger, routers: [router] }), users, roles, identity, userWith, root };
}

describe("GET /users", () => {
  it("responde 401 sin token y 403 sin el permiso users:read", async () => {
    const { app, userWith } = await build();
    const { auth } = await userWith("ana@example.com", ["users:update"]);

    const anonymous = await request(app).get("/users");
    const forbidden = await request(app).get("/users").set("Authorization", auth);

    expect(anonymous.status).toBe(401);
    expect([forbidden.status, forbidden.body.code]).toEqual([403, "PERMISSION_DENIED"]);
  });

  it("responde el sobre { data, meta }, paginado y sin datos privados", async () => {
    const { app, userWith, root } = await build();
    await userWith("ana@example.com", []);
    await userWith("beto@example.com", []);

    const res = await request(app).get("/users?page=1&pageSize=2").set("Authorization", root.auth);

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(res.body.data.map((user: { email: string }) => user.email)).toEqual([
      "ana@example.com",
      "beto@example.com",
    ]);
    expect(res.body).not.toHaveProperty("items");
    expect(JSON.stringify(res.body)).not.toMatch(/uid-|firebaseUid|hash/i);
  });

  it("cada elemento trae sus roles, por nombre", async () => {
    const { app, userWith, root } = await build();
    await userWith("ana@example.com", ["users:read"]);

    const res = await request(app).get("/users?q=ana").set("Authorization", root.auth);

    expect(res.body.data[0].roles).toEqual(["Rol de ana"]);
    const rootItem = (await request(app).get("/users?q=root").set("Authorization", root.auth)).body
      .data[0];
    expect(rootItem.roles).toEqual(["SUPER_ADMIN"]);
  });

  it("busca con q, ordena con sort y filtra con filter[...]", async () => {
    const { app, userWith, root, users } = await build();
    await userWith("ana@example.com", []);
    const { user: beto } = await userWith("beto@example.com", ["users:read"]);
    await users.update(beto.deactivate());

    const search = await request(app).get("/users?q=ROOT").set("Authorization", root.auth);
    const sorted = await request(app).get("/users?sort=email:desc").set("Authorization", root.auth);
    const inactive = await request(app)
      .get("/users?filter[status]=INACTIVE")
      .set("Authorization", root.auth);
    const byRole = await request(app)
      .get("/users?filter[role]=rol%20de%20beto")
      .set("Authorization", root.auth);

    const emailsOf = (res: request.Response) =>
      res.body.data.map((user: { email: string }) => user.email);
    expect(emailsOf(search)).toEqual(["root@example.com"]);
    expect(emailsOf(sorted)).toEqual(["root@example.com", "beto@example.com", "ana@example.com"]);
    expect(emailsOf(inactive)).toEqual(["beto@example.com"]);
    expect(emailsOf(byRole)).toEqual(["beto@example.com"]);
  });

  it("filtra por rango de fecha de alta", async () => {
    const { app, root } = await build();

    const future = await request(app)
      .get("/users?filter[createdAt][from]=2999-01-01")
      .set("Authorization", root.auth);
    const all = await request(app)
      .get("/users?filter[createdAt][from]=2000-01-01&filter[createdAt][to]=2999-01-01")
      .set("Authorization", root.auth);

    expect(future.body.meta.total).toBe(0);
    expect(all.body.meta.total).toBe(1);
  });

  it("una página más allá del final responde 200 con data vacío y el meta correcto", async () => {
    const { app, root } = await build();

    const res = await request(app).get("/users?page=9").set("Authorization", root.auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [],
      meta: { page: 9, pageSize: 20, total: 1, totalPages: 1 },
    });
  });

  it.each([
    "page=0",
    "pageSize=101",
    "page=abc",
    "orden=email",
    "search=ana",
    "sort=password:asc",
    "sort=email:up",
    "filter[status]=BANEADO",
    "filter[password]=x",
    "filter[createdAt][from]=ayer",
    "page=1&page=2",
  ])("rechaza la consulta ?%s con 400", async (query) => {
    const { app, root } = await build();

    const res = await request(app).get(`/users?${query}`).set("Authorization", root.auth);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.errors.length).toBeGreaterThan(0);
  });
});

describe("POST /users", () => {
  const body = { email: "Nuevo@Example.com", firstName: "Nuevo", lastName: "Usuario" };

  it("exige autenticación y el permiso users:manage", async () => {
    const { app, userWith } = await build();
    const { auth } = await userWith("ana@example.com", ["users:update"]);

    const anonymous = await request(app).post("/users").send(body);
    const forbidden = await request(app).post("/users").set("Authorization", auth).send(body);

    expect(anonymous.status).toBe(401);
    expect([forbidden.status, forbidden.body.code]).toEqual([403, "PERMISSION_DENIED"]);
  });

  it("un superadministrador crea el usuario con roles y recibe el enlace de reseteo; los claims se escriben", async () => {
    const { app, roles, root, users, identity } = await build();
    const support = Role.create({ name: "Soporte", permissions: ["users:read"] });
    await roles.add(support);

    const res = await request(app)
      .post("/users")
      .set("Authorization", root.auth)
      .send({ ...body, roleIds: [support.publicId] });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: "nuevo@example.com", status: "ACTIVE" });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.passwordResetLink).toContain("nuevo%40example.com");
    const created = await users.findByEmail("nuevo@example.com");
    expect(identity.accounts.get(created?.firebaseUid ?? "")?.claims).toEqual({
      userId: res.body.user.publicId,
      roles: ["Soporte"],
    });
    const listed = await request(app).get("/users?q=nuevo").set("Authorization", root.auth);
    expect(listed.body.data[0].roles).toEqual(["Soporte"]);
  });

  it("el enlace de reseteo no llega al log de peticiones", async () => {
    const lines: string[] = [];
    const logger = pino({ level: "trace" }, { write: (line: string) => void lines.push(line) });
    const { app, root } = await build(logger);

    const res = await request(app).post("/users").set("Authorization", root.auth).send(body);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(res.body.passwordResetLink).toBeTruthy();
    const log = lines.join("");
    expect(log).toContain('"url":"/users"');
    expect(log).not.toContain(res.body.passwordResetLink);
    expect(log).not.toMatch(/passwordResetLink|oobCode/);
  });

  it("quien no es superadministrador crea el usuario pero no recibe el enlace", async () => {
    const { app, userWith, identity } = await build();
    const manager = await userWith("gestor@example.com", ["users:manage"]);

    const res = await request(app).post("/users").set("Authorization", manager.auth).send(body);

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("nuevo@example.com");
    expect(res.body).not.toHaveProperty("passwordResetLink");
    expect(JSON.stringify(res.body)).not.toMatch(/oobCode|reset/i);
    expect(identity.accounts.size).toBe(1);
  });

  it("solo un superadministrador concede SUPER_ADMIN", async () => {
    const { app, userWith, users } = await build();
    const manager = await userWith("gestor@example.com", ["users:manage"]);

    const res = await request(app)
      .post("/users")
      .set("Authorization", manager.auth)
      .send({ ...body, roleIds: [SUPER_ADMIN_ID] });

    expect([res.status, res.body.code]).toEqual([403, "SUPER_ADMIN_REQUIRED"]);
    expect(await users.findByEmail("nuevo@example.com")).toBeNull();
  });

  it("un correo repetido es 409 EMAIL_ALREADY_EXISTS y no crea nada en la identidad", async () => {
    const { app, root, identity } = await build();
    await request(app).post("/users").set("Authorization", root.auth).send(body);
    const accounts = identity.accounts.size;

    const res = await request(app).post("/users").set("Authorization", root.auth).send(body);

    expect([res.status, res.body.code]).toEqual([409, "EMAIL_ALREADY_EXISTS"]);
    expect(identity.accounts.size).toBe(accounts);
  });

  it("un correo que ya existe en el proveedor responde 409 IDENTITY_EMAIL_ALREADY_EXISTS", async () => {
    const { app, root, identity } = await build();
    identity.addAccount("uid-viejo", "nuevo@example.com");

    const res = await request(app).post("/users").set("Authorization", root.auth).send(body);

    expect([res.status, res.body.code]).toEqual([409, "IDENTITY_EMAIL_ALREADY_EXISTS"]);
  });

  it("rechaza campos desconocidos: contraseña, uid y estado no se fijan desde la petición", async () => {
    const { app, root } = await build();

    for (const extra of [
      { password: "secreta-larga-123" },
      { firebaseUid: "uid-x" },
      { status: "INACTIVE" },
    ]) {
      const res = await request(app)
        .post("/users")
        .set("Authorization", root.auth)
        .send({ ...body, ...extra });
      expect(res.status).toBe(400);
    }
  });
});

describe("PATCH /users/:id", () => {
  it("exige users:update", async () => {
    const { app, userWith, root } = await build();
    const { auth } = await userWith("ana@example.com", ["users:read"]);

    const res = await request(app)
      .patch(`/users/${root.user.publicId}`)
      .set("Authorization", auth)
      .send({ firstName: "X" });

    expect([res.status, res.body.code]).toEqual([403, "PERMISSION_DENIED"]);
  });

  it("edita el perfil y devuelve el usuario actualizado", async () => {
    const { app, userWith, root } = await build();
    const { user } = await userWith("ana@example.com", []);

    const res = await request(app)
      .patch(`/users/${user.publicId}`)
      .set("Authorization", root.auth)
      .send({ firstName: "Anita", mobilePhone: "+573001234567", locale: "en" });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      publicId: user.publicId,
      email: "ana@example.com",
      firstName: "Anita",
      mobilePhone: "+573001234567",
      locale: "en",
    });
  });

  it.each([
    [{ email: "otro@example.com" }, "el correo es inmutable"],
    [{ status: "INACTIVE" }, "el estado tiene su propia ruta"],
    [{ password: "x" }, "no toca credenciales"],
    [{}, "sin cambios"],
  ])("rechaza %j (%s) con 400", async (payload, _motivo) => {
    const { app, userWith, root } = await build();
    const { user } = await userWith("ana@example.com", []);

    const res = await request(app)
      .patch(`/users/${user.publicId}`)
      .set("Authorization", root.auth)
      .send(payload);

    expect([res.status, res.body.code]).toEqual([400, "VALIDATION_ERROR"]);
  });

  it("un valor inválido da su código y un usuario inexistente da 404", async () => {
    const { app, userWith, root } = await build();
    const { user } = await userWith("ana@example.com", []);

    const invalid = await request(app)
      .patch(`/users/${user.publicId}`)
      .set("Authorization", root.auth)
      .send({ mobilePhone: "123" });
    const missing = await request(app)
      .patch(`/users/${MISSING}`)
      .set("Authorization", root.auth)
      .send({ firstName: "X" });

    expect([invalid.status, invalid.body.code]).toEqual([400, "INVALID_PHONE"]);
    expect([missing.status, missing.body.code]).toEqual([404, "USER_NOT_FOUND"]);
  });
});

describe("GET /users/:id", () => {
  it("devuelve el usuario o 404 USER_NOT_FOUND", async () => {
    const { app, userWith, root } = await build();
    const { user } = await userWith("ana@example.com", []);

    const found = await request(app).get(`/users/${user.publicId}`).set("Authorization", root.auth);
    const missing = await request(app).get(`/users/${MISSING}`).set("Authorization", root.auth);

    expect(found.status).toBe(200);
    expect(found.body.user).toMatchObject({ publicId: user.publicId, email: "ana@example.com" });
    expect([missing.status, missing.body.code]).toEqual([404, "USER_NOT_FOUND"]);
  });
});

describe("PATCH /users/:id/status", () => {
  it("exige el permiso users:update", async () => {
    const { app, userWith, root } = await build();
    const { auth } = await userWith("lector@example.com", ["users:read"]);

    const res = await request(app)
      .patch(`/users/${root.user.publicId}/status`)
      .set("Authorization", auth)
      .send({ status: "INACTIVE" });

    expect([res.status, res.body.code]).toEqual([403, "PERMISSION_DENIED"]);
  });

  it("desactiva a un usuario, que deja de poder usar la API al instante", async () => {
    const { app, userWith, root } = await build();
    const ana = await userWith("ana@example.com", ["users:read"]);

    const res = await request(app)
      .patch(`/users/${ana.user.publicId}/status`)
      .set("Authorization", root.auth)
      .send({ status: "INACTIVE" });

    expect(res.status).toBe(200);
    expect(res.body.user.status).toBe("INACTIVE");
    const blocked = await request(app).get("/users").set("Authorization", ana.auth);
    expect([blocked.status, blocked.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
  });

  it("no deja desactivarse a uno mismo", async () => {
    const { app, root } = await build();

    const res = await request(app)
      .patch(`/users/${root.user.publicId}/status`)
      .set("Authorization", root.auth)
      .send({ status: "INACTIVE" });

    expect([res.status, res.body.code]).toEqual([409, "CANNOT_DEACTIVATE_SELF"]);
  });

  it("solo un superadministrador puede desactivar a otro", async () => {
    const { app, userWith, root } = await build();
    const gestor = await userWith("gestor@example.com", ["users:update"]);

    const res = await request(app)
      .patch(`/users/${root.user.publicId}/status`)
      .set("Authorization", gestor.auth)
      .send({ status: "INACTIVE" });

    expect([res.status, res.body.code]).toEqual([403, "SUPER_ADMIN_REQUIRED"]);
  });

  it.each([{}, { status: "DELETED" }, { status: "ACTIVE", role: "x" }])(
    "rechaza el cuerpo %j",
    async (body) => {
      const { app, root } = await build();

      const res = await request(app)
        .patch(`/users/${root.user.publicId}/status`)
        .set("Authorization", root.auth)
        .send(body);

      expect([res.status, res.body.code]).toEqual([400, "VALIDATION_ERROR"]);
    },
  );

  it("siempre queda un superadministrador activo: uno desactiva al otro, pero nadie al último", async () => {
    const { app, userWith, root } = await build();
    const second = await userWith("segundo@example.com", "SUPER_ADMIN");

    const off = await request(app)
      .patch(`/users/${second.user.publicId}/status`)
      .set("Authorization", root.auth)
      .send({ status: "INACTIVE" });
    const last = await request(app)
      .patch(`/users/${root.user.publicId}/status`)
      .set("Authorization", root.auth)
      .send({ status: "INACTIVE" });
    const byInactive = await request(app)
      .patch(`/users/${root.user.publicId}/status`)
      .set("Authorization", second.auth)
      .send({ status: "INACTIVE" });

    expect(off.status).toBe(200);
    expect([last.status, last.body.code]).toEqual([409, "CANNOT_DEACTIVATE_SELF"]);
    expect([byInactive.status, byInactive.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
    expect(
      (await request(app).get("/users?filter[status]=ACTIVE").set("Authorization", root.auth)).body
        .meta.total,
    ).toBe(1);
  });

  it("responde 404 si el usuario no existe", async () => {
    const { app, root } = await build();

    const res = await request(app)
      .patch(`/users/${MISSING}/status`)
      .set("Authorization", root.auth)
      .send({ status: "INACTIVE" });

    expect([res.status, res.body.code]).toEqual([404, "USER_NOT_FOUND"]);
  });
});
