import { afterEach, describe, expect, it } from "vitest";
import { type ApiProcess, startApi } from "../helpers/server-process.ts";

/** Sin base de datos: arrancar y escuchar no la necesita. */
const base = {
  DATABASE_URL: "postgresql://app:app@127.0.0.1:1/none",
  JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-test",
};
const production = {
  ...base,
  NODE_ENV: "production",
  PASSWORD_RESET_URL: "https://app.example.com/reset-password",
  CORS_ORIGINS: "https://app.example.com",
};

describe("arranque de la API (proceso real)", { timeout: 30_000 }, () => {
  let api: ApiProcess | undefined;

  afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  const start = async (variables: Record<string, string>) => (api = await startApi(variables));

  it("no arranca con PASSWORD_RESET_LOG_LINK=true en producción", async () => {
    const process = await start({
      ...base,
      NODE_ENV: "production",
      PASSWORD_RESET_LOG_LINK: "true",
    });

    expect(await process.exited).toBe(1);
    expect(process.output()).toContain("PASSWORD_RESET_LOG_LINK");
    expect(process.output()).toContain("NODE_ENV=production");
    expect(process.output()).not.toContain("API listening");
  });

  it("no arranca con PASSWORD_RESET_LOG_LINK=true y una URL pública", async () => {
    const process = await start({
      ...base,
      PASSWORD_RESET_LOG_LINK: "true",
      PASSWORD_RESET_URL: "https://app.example.com/reset-password",
    });

    expect(await process.exited).toBe(1);
    expect(process.output()).toContain("PASSWORD_RESET_LOG_LINK");
    expect(process.output()).toContain("PASSWORD_RESET_URL");
    expect(process.output()).not.toContain("API listening");
  });

  it("en producción avisa de la URL local y de CORS vacío, y arranca", async () => {
    const process = await start({ ...base, NODE_ENV: "production" });

    await process.waitFor(/API listening/);
    expect(process.output()).toContain('"variable":"PASSWORD_RESET_URL"');
    expect(process.output()).toContain('"variable":"CORS_ORIGINS"');
  });

  it("en producción bien configurada no avisa", async () => {
    const process = await start(production);

    await process.waitFor(/API listening/);
    expect(process.output()).not.toContain('"variable":');
  });
});
