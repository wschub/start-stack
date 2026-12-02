import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { Role } from "../../src/data/models/role.ts";
import { User } from "../../src/data/models/user.entity.ts";
import { SUPER_ADMIN_ID } from "../helpers/role-fakes.ts";
import type { FakeIdentityProvider } from "../helpers/session-fakes.ts";
import { wire } from "../helpers/wire.ts";

const profile = { firstName: "Nora", lastName: "Nueva" };

/**
 * `POST /auth/register` en Firebase: la identidad ya existe en el proveedor y llega como token. Cada `build()`
 * registra su función aquí para que las pruebas llamen a `register(app)` o `register(app, correo)`.
 */
const registrars = new WeakMap<object, (email?: string) => request.Test>();
const register = (app: object, email = "nueva@example.com") => {
  const registrar = registrars.get(app);
  if (!registrar) throw new Error("app sin registrar");
  return registrar(email);
};

function build(options: { env?: boolean; registerLimit?: number } = {}) {
  const w = wire({
    ...(options.env === undefined
      ? { registrationEnv: "unset" as const }
      : { publicRegistration: options.env }),
    rateLimits: { register: { windowMs: 60_000, max: options.registerLimit ?? 1000 } },
  });
  const app = createApp({ routers: [w.authRouter(), w.settingsRouter()] });
  const { users, roles, settings: ts } = w;
  registrars.set(app, (email = "nueva@example.com") =>
    request(app)
      .post("/auth/register")
      .set(
        "Authorization",
        `Bearer ${(w.identity as FakeIdentityProvider).addAccount(`uid-${email}`, email)}`,
      )
      .send(profile),
  );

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
  return { app, users, roles, ts, userWith };
}

describe("el registro sigue al ajuste en cada petición", () => {
  it("cerrado por defecto: 404 REGISTRATION_DISABLED; al abrirlo registra; al cerrarlo, 404 otra vez", async () => {
    const { app, userWith, users } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    const toggle = (value: boolean) =>
      request(app)
        .patch("/settings/public_registration")
        .set("Authorization", root.auth)
        .send({ value });

    const closed = await register(app);
    expect([closed.status, closed.body.code]).toEqual([404, "REGISTRATION_DISABLED"]);

    await toggle(true);
    const opened = await register(app);
    expect(opened.status).toBe(201);

    await toggle(false);
    const again = await register(app, "otra@example.com");
    expect(again.status).toBe(404);
    expect(await users.findByEmail("otra@example.com")).toBeNull();
  });

  it("/auth/config lo lee del mismo ajuste", async () => {
    const { app, userWith } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    expect((await request(app).get("/auth/config")).body.publicRegistration).toBe(false);

    await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: true });

    expect((await request(app).get("/auth/config")).body.publicRegistration).toBe(true);
  });

  it("el 404 va antes del limitador: un registro cerrado no gasta cupo", async () => {
    const { app, userWith } = build({ registerLimit: 1 });
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    for (let i = 0; i < 3; i += 1) {
      expect((await register(app)).status).toBe(404);
    }

    await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: true });

    expect((await register(app)).status).toBe(201);
    const second = await register(app, "b@example.com");
    expect(second.status).toBe(429);
  });

  it("con .env en true abre el registro de entrada (origen env)", async () => {
    const { app } = build({ env: true });

    expect((await register(app)).status).toBe(201);
  });

  it("una cuenta que se registra recibe el rol por defecto de solo lectura", async () => {
    const { app, userWith, roles, users } = build();
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    const reader = Role.create({ name: "Lector", permissions: ["users:read"] });
    await roles.add(reader);
    await request(app)
      .patch("/settings/public_registration")
      .set("Authorization", root.auth)
      .send({ value: true });
    await request(app)
      .patch("/settings/default_registration_role")
      .set("Authorization", root.auth)
      .send({ value: reader.publicId });

    await register(app);

    const created = await users.findByEmail("nueva@example.com");
    expect((await roles.findByUser(created?.publicId ?? "")).map((r) => r.name)).toEqual([
      "Lector",
    ]);
  });

  it("si el rol por defecto se edita después a no-solo-lectura: la lista avisa y el registro sigue sin rol", async () => {
    const { app, userWith, roles, users, ts } = build({ env: true });
    const root = await userWith("root@example.com", "SUPER_ADMIN");
    const reader = Role.create({ name: "Lector", permissions: ["users:read"] });
    await roles.add(reader);
    await request(app)
      .patch("/settings/default_registration_role")
      .set("Authorization", root.auth)
      .send({ value: reader.publicId });
    await roles.update(reader.update({ permissions: ["users:read", "users:update"] }));

    const list = await request(app).get("/settings").set("Authorization", root.auth);
    const created = await register(app);

    expect(list.body.data[1]).toMatchObject({
      warning: "ROLE_NOT_READ_ONLY",
      valueLabel: "Lector",
    });
    expect(created.status).toBe(201);
    const user = await users.findByEmail("nueva@example.com");
    expect(await roles.findByUser(user?.publicId ?? "")).toEqual([]);
    expect(ts.logger.warnings.at(-1)?.context).toMatchObject({ problem: "ROLE_NOT_READ_ONLY" });
  });

  it("BD de ajustes caída sin caché y .env en true: el registro sigue CERRADO", async () => {
    const { app, ts } = build({ env: true });
    ts.repo.failing = true;

    const res = await register(app);

    expect([res.status, res.body.code]).toEqual([404, "REGISTRATION_DISABLED"]);
    expect(ts.logger.warnings.some((w) => w.context.setting === "public_registration")).toBe(true);
  });
});
