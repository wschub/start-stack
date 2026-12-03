import { describe, expect, it } from "vitest";
import { EnvError, loadEnv, productionWarnings } from "../../../src/config/env.ts";

const base = {
  DATABASE_URL: "postgresql://app:app@127.0.0.1:1/none",
  JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-test",
};

function errorOf(source: NodeJS.ProcessEnv): EnvError {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return error;
    throw error;
  }
  throw new Error("loadEnv no lanzó ningún error");
}

describe("PASSWORD_RESET_LOG_LINK", () => {
  it("está apagada por defecto", () => {
    expect(loadEnv(base).PASSWORD_RESET_LOG_LINK).toBe(false);
  });

  it.each([
    "http://localhost:5173/reset-password",
    "http://127.0.0.1:5173/reset-password",
    "https://localhost/reset-password",
  ])("se puede encender en local con %s", (url) => {
    const env = loadEnv({ ...base, PASSWORD_RESET_LOG_LINK: "true", PASSWORD_RESET_URL: url });
    expect(env.PASSWORD_RESET_LOG_LINK).toBe(true);
  });

  it("no deja arrancar con NODE_ENV=production", () => {
    const error = errorOf({ ...base, NODE_ENV: "production", PASSWORD_RESET_LOG_LINK: "true" });
    expect(error.variables).toEqual(["PASSWORD_RESET_LOG_LINK"]);
    expect(error.message).toContain("NODE_ENV=production");
    expect(error.message).toContain("set PASSWORD_RESET_LOG_LINK=false");
  });

  it.each([
    "https://app.example.com/reset-password",
    "http://localhost.example.com/reset-password",
    "http://192.168.1.20:5173/reset-password",
  ])("no deja arrancar si PASSWORD_RESET_URL no es de esta máquina: %s", (url) => {
    const error = errorOf({ ...base, PASSWORD_RESET_LOG_LINK: "true", PASSWORD_RESET_URL: url });
    expect(error.variables).toEqual(["PASSWORD_RESET_LOG_LINK"]);
    expect(error.message).toContain("PASSWORD_RESET_URL");
    expect(error.message).toContain("set PASSWORD_RESET_LOG_LINK=false");
  });

  it("apagada no pone condiciones a producción ni a la URL", () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: "production",
      PASSWORD_RESET_LOG_LINK: "false",
      PASSWORD_RESET_URL: "https://app.example.com/reset-password",
    });
    expect(env.PASSWORD_RESET_LOG_LINK).toBe(false);
  });

  it.each(["yes", "1", ""])("rechaza el valor %j", (value) => {
    expect(errorOf({ ...base, PASSWORD_RESET_LOG_LINK: value }).variables).toEqual([
      "PASSWORD_RESET_LOG_LINK",
    ]);
  });
});

describe("avisos de producción", () => {
  const good = {
    ...base,
    NODE_ENV: "production",
    PASSWORD_RESET_URL: "https://app.example.com/reset-password",
    CORS_ORIGINS: "https://app.example.com",
  };
  const warnedBy = (source: NodeJS.ProcessEnv) =>
    productionWarnings(loadEnv(source)).map((warning) => warning.variable);

  it("no hay ninguno con una configuración de producción correcta", () => {
    expect(warnedBy(good)).toEqual([]);
  });

  it("fuera de producción no avisa de nada", () => {
    expect(warnedBy(base)).toEqual([]);
  });

  it.each([
    "http://localhost:5173/reset-password",
    "https://127.0.0.1/reset-password",
    "http://app.example.com/reset-password",
  ])("avisa de PASSWORD_RESET_URL=%s", (url) => {
    expect(warnedBy({ ...good, PASSWORD_RESET_URL: url })).toEqual(["PASSWORD_RESET_URL"]);
  });

  it.each(["", "http://app.example.com", "https://app.example.com,http://admin.example.com"])(
    "avisa de CORS_ORIGINS=%j",
    (origins) => {
      expect(warnedBy({ ...good, CORS_ORIGINS: origins })).toEqual(["CORS_ORIGINS"]);
    },
  );
});
