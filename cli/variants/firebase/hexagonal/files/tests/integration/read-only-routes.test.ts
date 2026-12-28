import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeTestApp, superAdminAuth } from "../helpers/identity.ts";
import { startTestDatabase, type TestDatabase } from "../helpers/postgres.ts";

/**
 * La cookie de sesión es SameSite=Lax: el navegador la envía al seguir un enlace desde otro sitio, y la defensa CSRF
 * no mira los GET. Por eso ningún GET puede cambiar nada. Se recorren todas las rutas de la aplicación compuesta,
 * también las de los módulos que se añadan después.
 */
interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

function getPaths(stack: readonly Layer[]): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) return layer.route.methods["get"] ? [layer.route.path] : [];
    return getPaths(layer.handle?.stack ?? []);
  });
}

/** Todas las filas de todas las tablas. */
async function snapshot({ prisma }: TestDatabase): Promise<Record<string, string>> {
  const tables = await prisma.$queryRawUnsafe<{ name: string }[]>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  const rows: Record<string, string> = {};
  for (const { name } of tables) {
    const [table] = await prisma.$queryRawUnsafe<{ rows: string }[]>(
      `SELECT coalesce(string_agg(t::text, chr(10) ORDER BY t::text), '') AS rows FROM "${name}" t`,
    );
    rows[name] = table?.rows ?? "";
  }
  return rows;
}

describe("los GET no cambian nada (Postgres real)", () => {
  let db: TestDatabase;
  let composed: ReturnType<typeof composeTestApp>;
  let auth: string;
  let ids: { user: string; role: string };

  beforeAll(async () => {
    db = await startTestDatabase();
    composed = composeTestApp(db.url, {
      SESSION_COOKIE_ENABLED: "true",
      CORS_ORIGINS: "https://app.example.com",
    });
    auth = await superAdminAuth(composed, db);
    const get = (path: string) => request(composed.app).get(path).set("Authorization", auth);
    ids = {
      user: (await get("/auth/me")).body.user.publicId,
      role: (await db.prisma.role.findFirstOrThrow()).publicId,
    };
  });

  afterAll(async () => {
    await composed?.shutdown();
    await db?.stop();
  });

  it("recorrerlos todos deja la base igual", async () => {
    const paths = getPaths((composed.app as Express).router.stack as unknown as Layer[]);
    expect(paths).toEqual(
      expect.arrayContaining(["/auth/config", "/auth/me", "/users", "/users/:id", "/roles/:id"]),
    );
    const before = await snapshot(db);
    expect(before["users"]).toContain("root@example.com");

    for (const path of paths) {
      const id = path.startsWith("/roles") ? ids.role : ids.user;
      const res = await request(composed.app)
        .get(path.replace(/:\w+/g, id))
        .set("Authorization", auth);
      // Tiene que haber llegado a la ruta; un módulo añadido puede no tener ese id (404).
      expect([200, 404], `GET ${path} → ${res.status}`).toContain(res.status);
    }

    expect(await snapshot(db)).toEqual(before);
  });

  it("con la cookie activada, CORS sigue sin admitir credenciales", async () => {
    const res = await request(composed.app)
      .options("/auth/session")
      .set("Origin", "https://app.example.com")
      .set("Access-Control-Request-Method", "POST");

    expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });
});
