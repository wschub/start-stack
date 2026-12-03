import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../../../src/config/env.ts";

const database = { DATABASE_URL: "postgresql://clean:clean@127.0.0.1:55434/clean_mockup" };
/** Lo mínimo que arranca: la base de datos y las credenciales de Google del entorno. */
const valid = { ...database, FIREBASE_USE_DEFAULT_CREDENTIALS: "true" };
/** Clave RSA desechable, generada en cada ejecución: no hay ninguna en el repositorio. */
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const escapedKey = privateKey.replaceAll("\n", "\\n");
const firebase = {
  FIREBASE_PROJECT_ID: "mi-proyecto",
  FIREBASE_CLIENT_EMAIL: "firebase-adminsdk@mi-proyecto.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: escapedKey,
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

describe("credenciales de Firebase", () => {
  const MODES = ["development", "test", "production"] as const;
  const NAMES = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];

  it.each(MODES)("en %s las tres son obligatorias y el error las nombra todas", (mode) => {
    expect(errorOf({ ...database, NODE_ENV: mode }).variables).toEqual(NAMES);
  });

  it("el error dice dónde obtenerlas y cómo usar las credenciales del entorno", () => {
    const { message } = errorOf(database);

    expect(message).toContain("Project settings → Service accounts → Generate new private key");
    expect(message).toContain(".env");
    expect(message).toContain("FIREBASE_USE_DEFAULT_CREDENTIALS=true");
  });

  it("una variable vacía cuenta como ausente y señala solo las que faltan", () => {
    expect(errorOf({ ...database, ...firebase, FIREBASE_PRIVATE_KEY: "" }).variables).toEqual([
      "FIREBASE_PRIVATE_KEY",
    ]);
  });

  it.each([
    ["con \\n escritos como texto", escapedKey],
    ["con saltos de línea reales", privateKey],
    ["con saltos de Windows", privateKey.replaceAll("\n", "\r\n")],
  ])("acepta la clave %s y no la modifica", (_, key) => {
    const env = loadEnv({ ...database, ...firebase, FIREBASE_PRIVATE_KEY: key });

    expect(env.FIREBASE_PRIVATE_KEY).toBe(key);
    expect(env.FIREBASE_USE_DEFAULT_CREDENTIALS).toBe(false);
  });

  it.each([
    ["que no es una clave", "esto-no-es-una-clave-privada"],
    ["truncada", escapedKey.slice(0, 300)],
    ["con comillas literales", `"${escapedKey}"`],
    ["sin saltos de línea", privateKey.replaceAll("\n", " ")],
  ])("rechaza al arrancar una clave %s, explica el formato y no la imprime", (_, key) => {
    const error = errorOf({ ...database, ...firebase, FIREBASE_PRIVATE_KEY: key });

    expect(error.variables).toEqual(["FIREBASE_PRIVATE_KEY"]);
    for (const hint of ["\\n", "quotes", "truncat", "BEGIN PRIVATE KEY"]) {
      expect(error.message).toContain(hint);
    }
    // Ni entera ni a trozos.
    for (let start = 30; start + 12 <= key.length - 40; start += 12) {
      expect(error.message).not.toContain(key.slice(start, start + 12));
    }
    expect(error.message).not.toContain("esto-no-es");
  });

  it("con FIREBASE_USE_DEFAULT_CREDENTIALS=true las tres no hacen falta, tampoco en producción", () => {
    const env = loadEnv({ ...valid, NODE_ENV: "production" });

    expect(env.FIREBASE_USE_DEFAULT_CREDENTIALS).toBe(true);
    expect(env.FIREBASE_PRIVATE_KEY).toBeUndefined();
  });

  it("con las credenciales del entorno la clave no se lee ni se valida", () => {
    expect(() => loadEnv({ ...valid, FIREBASE_PRIVATE_KEY: "basura" })).not.toThrow();
  });

  it("las opciones secundarias están apagadas y se encienden con true", () => {
    const env = loadEnv({
      ...valid,
      FIREBASE_CHECK_REVOKED: "true",
      FIREBASE_REQUIRE_EMAIL_VERIFIED: "true",
    });

    expect([env.FIREBASE_CHECK_REVOKED, env.FIREBASE_REQUIRE_EMAIL_VERIFIED]).toEqual([true, true]);
  });

  it.each(["FIREBASE_CHECK_REVOKED", "FIREBASE_USE_DEFAULT_CREDENTIALS"])(
    "rechaza %s con un valor que no sea true o false",
    (name) => {
      expect(errorOf({ ...valid, [name]: "yes" }).variables).toEqual([name]);
    },
  );
});
