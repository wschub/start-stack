import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, type TestDatabase } from "../helpers/postgres.ts";
import { type ApiProcess, startApi } from "../helpers/server-process.ts";

const PASSWORD = "una-clave-bastante-larga";
const RESET_LINE = /.*password reset requested.*\n/;

describe("recuperación de contraseña en el log (API real y Postgres real)", () => {
  let db: TestDatabase;
  let api: ApiProcess | undefined;

  beforeAll(async () => {
    db = await startTestDatabase();
  });

  afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  afterAll(async () => {
    await db?.stop();
  });

  /** Arranca en local, registra una cuenta, pide recuperarla y devuelve la línea del log. */
  async function forgot(email: string, variables: Record<string, string>): Promise<string> {
    api = await startApi({
      NODE_ENV: "development",
      DATABASE_URL: db.url,
      JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-log",
      PUBLIC_REGISTRATION: "true",
      ...variables,
    });
    await api.waitFor(/API listening/);
    const post = (path: string, body: object) =>
      fetch(`http://127.0.0.1:${api?.port}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const account = { email, password: PASSWORD, firstName: "Ana", lastName: "Log" };
    expect((await post("/auth/register", account)).status).toBe(201);
    expect((await post("/auth/password/forgot", { email })).status).toBe(202);
    return api.waitFor(RESET_LINE);
  }

  it("en local con PASSWORD_RESET_LOG_LINK=true muestra el enlace", async () => {
    const line = await forgot("con-enlace@example.com", { PASSWORD_RESET_LOG_LINK: "true" });

    expect(line).toMatch(/"link":"http:\/\/localhost:5173\/reset-password\?token=[^"]+"/);
  });

  it("sin la variable solo registra que hubo una solicitud, sin token ni correo", async () => {
    const line = await forgot("sin-enlace@example.com", {});

    expect(line).not.toMatch(/token|"link":|"code":|sin-enlace@example\.com/);
    expect(api?.output()).not.toContain("token=");
  });
});
