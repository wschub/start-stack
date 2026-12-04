import { describe, expect, it } from "vitest";
import { loadEnv, productionWarnings } from "../../../src/config/env.ts";

/** Lo mínimo que arranca: la base de datos y las credenciales de Google del entorno. */
const base = {
  DATABASE_URL: "postgresql://clean:clean@127.0.0.1:1/none",
  FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
};

describe("avisos de producción", () => {
  const good = {
    ...base,
    NODE_ENV: "production",
    CORS_ORIGINS: "https://app.example.com",
    FIREBASE_CHECK_REVOKED: "true",
  };
  const warnedBy = (source: NodeJS.ProcessEnv) =>
    productionWarnings(loadEnv(source)).map((warning) => warning.variable);

  it("no hay ninguno con una configuración de producción correcta", () => {
    expect(warnedBy(good)).toEqual([]);
  });

  it("fuera de producción no avisa de nada", () => {
    expect(warnedBy(base)).toEqual([]);
  });

  it.each(["", "http://app.example.com", "https://app.example.com,http://admin.example.com"])(
    "avisa de CORS_ORIGINS=%j",
    (origins) => {
      expect(warnedBy({ ...good, CORS_ORIGINS: origins })).toEqual(["CORS_ORIGINS"]);
    },
  );

  it.each([undefined, "false"])(
    "avisa de FIREBASE_CHECK_REVOKED=%j: qué sigue valiendo y qué es inmediato",
    (value) => {
      expect(productionWarnings(loadEnv({ ...good, FIREBASE_CHECK_REVOKED: value }))).toEqual([
        {
          variable: "FIREBASE_CHECK_REVOKED",
          message:
            "is false: accounts disabled or sessions revoked in Firebase stay valid for up to 1 h; " +
            "deactivating users from the API is immediate",
        },
      ]);
    },
  );

  it.each(["development", "test"])("en %s no avisa de FIREBASE_CHECK_REVOKED=false", (mode) => {
    expect(warnedBy({ ...base, NODE_ENV: mode, FIREBASE_CHECK_REVOKED: "false" })).toEqual([]);
  });

  it("el aviso de FIREBASE_CHECK_REVOKED no oculta el de CORS", () => {
    expect(warnedBy({ ...good, CORS_ORIGINS: "", FIREBASE_CHECK_REVOKED: "false" })).toEqual([
      "CORS_ORIGINS",
      "FIREBASE_CHECK_REVOKED",
    ]);
  });
});
