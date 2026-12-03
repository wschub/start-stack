import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../../../src/config/env.ts";

const valid = {
  DATABASE_URL: "postgresql://clean:clean@127.0.0.1:55432/clean_mockup",
  FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
};

function variablesOf(source: NodeJS.ProcessEnv): readonly string[] {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return error.variables;
    throw error;
  }
  throw new Error("loadEnv no lanzó ningún error");
}

describe("PUBLIC_REGISTRATION", () => {
  it("es opcional (sin definir no hay valor inicial: el ajuste vale false) y acepta true o false", () => {
    expect(loadEnv(valid).PUBLIC_REGISTRATION).toBeUndefined();
    expect(loadEnv({ ...valid, PUBLIC_REGISTRATION: "false" }).PUBLIC_REGISTRATION).toBe(false);
    expect(loadEnv({ ...valid, PUBLIC_REGISTRATION: "true" }).PUBLIC_REGISTRATION).toBe(true);
  });

  it.each(["yes", "1", "FALSE", ""])("rechaza PUBLIC_REGISTRATION=%j", (value) => {
    expect(variablesOf({ ...valid, PUBLIC_REGISTRATION: value })).toEqual(["PUBLIC_REGISTRATION"]);
  });
});

describe("CORS_ORIGINS", () => {
  it("es una lista vacía por defecto", () => {
    expect(loadEnv(valid).CORS_ORIGINS).toEqual([]);
    expect(loadEnv({ ...valid, CORS_ORIGINS: "" }).CORS_ORIGINS).toEqual([]);
  });

  it("separa por comas y recorta espacios", () => {
    const env = loadEnv({
      ...valid,
      CORS_ORIGINS: "https://app.example.com, http://localhost:5173",
    });
    expect(env.CORS_ORIGINS).toEqual(["https://app.example.com", "http://localhost:5173"]);
  });

  it.each([
    "*",
    "app.example.com",
    "https://app.example.com/",
    "https://app.example.com/ruta",
    "ftp://app.example.com",
    "https://app.example.com:443",
  ])("rechaza el origen %s", (origin) => {
    expect(variablesOf({ ...valid, CORS_ORIGINS: origin })).toEqual(["CORS_ORIGINS"]);
  });
});

describe("SETTINGS_CACHE_TTL_SECONDS", () => {
  it("vale 5 por defecto y acepta de 0 a 300", () => {
    expect(loadEnv(valid).SETTINGS_CACHE_TTL_SECONDS).toBe(5);
    expect(loadEnv({ ...valid, SETTINGS_CACHE_TTL_SECONDS: "0" }).SETTINGS_CACHE_TTL_SECONDS).toBe(
      0,
    );
    expect(
      loadEnv({ ...valid, SETTINGS_CACHE_TTL_SECONDS: "300" }).SETTINGS_CACHE_TTL_SECONDS,
    ).toBe(300);
  });

  it.each(["-1", "301", "1.5", "abc"])("rechaza SETTINGS_CACHE_TTL_SECONDS=%j", (value) => {
    expect(variablesOf({ ...valid, SETTINGS_CACHE_TTL_SECONDS: value })).toEqual([
      "SETTINGS_CACHE_TTL_SECONDS",
    ]);
  });
});
