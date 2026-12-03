import { describe, expect, it } from "vitest";
import { loadEnv, productionWarnings } from "../../../src/config/env.ts";

/** Lo mínimo que arranca: la base de datos y las credenciales de Google del entorno. */
const base = {
  DATABASE_URL: "postgresql://clean:clean@127.0.0.1:1/none",
  FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
};

describe("avisos de producción", () => {
  const good = { ...base, NODE_ENV: "production", CORS_ORIGINS: "https://app.example.com" };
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
});
