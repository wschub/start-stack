import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../../../src/config/env.ts";

const valid = { DATABASE_URL: "postgresql://clean:clean@127.0.0.1:55434/clean_mockup" };
const firebase = {
  FIREBASE_PROJECT_ID: "mi-proyecto",
  FIREBASE_CLIENT_EMAIL: "firebase-adminsdk@mi-proyecto.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",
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

describe("loadEnv", () => {
  it("aplica valores por defecto", () => {
    // toMatchObject: un patrón añadido con `start-stack add pattern` suma variables propias.
    expect(loadEnv(valid)).toMatchObject({
      NODE_ENV: "development",
      PORT: 3000,
      DATABASE_URL: valid.DATABASE_URL,
      LOG_LEVEL: "info",
      SETTINGS_CACHE_TTL_SECONDS: 5,
      CORS_ORIGINS: [],
      TRUST_PROXY: 0,
      FIREBASE_CHECK_REVOKED: false,
      FIREBASE_REQUIRE_EMAIL_VERIFIED: false,
    });
  });

  it("ya no conoce las variables de JWT, cookies ni recuperación de contraseña", () => {
    const env = loadEnv({
      ...valid,
      JWT_ACCESS_SECRET: "x",
      COOKIE_SAME_SITE: "none",
      ACCESS_TOKEN_EXPIRATION_TIME: "abc",
    });

    for (const name of ["JWT_ACCESS_SECRET", "COOKIE_SAME_SITE", "ACCESS_TOKEN_EXPIRATION_TIME"]) {
      expect(env).not.toHaveProperty(name);
    }
  });

  it("convierte PORT a número", () => {
    expect(loadEnv({ ...valid, PORT: "8080" }).PORT).toBe(8080);
  });

  it("exige DATABASE_URL", () => {
    expect(errorOf({}).variables).toContain("DATABASE_URL");
  });

  it("no incluye los valores en el mensaje de error", () => {
    const error = errorOf({ DATABASE_URL: "not-a-url-secret123" });

    expect(error.variables).toEqual(["DATABASE_URL"]);
    expect(error.message).not.toContain("secret123");
  });
});

describe("Firebase", () => {
  it("en desarrollo las credenciales son opcionales (valen las de Google por defecto)", () => {
    const env = loadEnv(valid);

    expect(env.FIREBASE_PROJECT_ID).toBeUndefined();
    expect(env.FIREBASE_PRIVATE_KEY).toBeUndefined();
  });

  it("una variable vacía cuenta como ausente", () => {
    const env = loadEnv({ ...valid, FIREBASE_PROJECT_ID: "", FIREBASE_PRIVATE_KEY: "" });

    expect(env.FIREBASE_PROJECT_ID).toBeUndefined();
    expect(env.FIREBASE_PRIVATE_KEY).toBeUndefined();
  });

  it("en producción las tres son obligatorias y el error las nombra todas", () => {
    const error = errorOf({ ...valid, NODE_ENV: "production" });

    expect(error.variables).toEqual([
      "FIREBASE_PROJECT_ID",
      "FIREBASE_CLIENT_EMAIL",
      "FIREBASE_PRIVATE_KEY",
    ]);
  });

  it("en producción señala solo las que faltan", () => {
    const partial = { ...firebase, FIREBASE_PRIVATE_KEY: "" };

    expect(errorOf({ ...valid, ...partial, NODE_ENV: "production" }).variables).toEqual([
      "FIREBASE_PRIVATE_KEY",
    ]);
  });

  it("en producción arranca con las tres y no toca la clave privada", () => {
    const env = loadEnv({ ...valid, ...firebase, NODE_ENV: "production" });

    expect(env.FIREBASE_PRIVATE_KEY).toBe(firebase.FIREBASE_PRIVATE_KEY);
  });

  it("el error de producción no incluye los valores de las demás variables", () => {
    const error = errorOf({ ...valid, FIREBASE_PRIVATE_KEY: "SECRETO", NODE_ENV: "production" });

    expect(error.message).not.toContain("SECRETO");
  });

  it("las opciones secundarias están apagadas y se encienden con true", () => {
    const env = loadEnv({
      ...valid,
      FIREBASE_CHECK_REVOKED: "true",
      FIREBASE_REQUIRE_EMAIL_VERIFIED: "true",
    });

    expect([env.FIREBASE_CHECK_REVOKED, env.FIREBASE_REQUIRE_EMAIL_VERIFIED]).toEqual([true, true]);
  });

  it.each(["yes", "1", "TRUE"])("rechaza FIREBASE_CHECK_REVOKED=%s", (value) => {
    expect(errorOf({ ...valid, FIREBASE_CHECK_REVOKED: value }).variables).toEqual([
      "FIREBASE_CHECK_REVOKED",
    ]);
  });
});
