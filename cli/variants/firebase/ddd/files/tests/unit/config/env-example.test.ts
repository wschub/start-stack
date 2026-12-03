import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENV_VARIABLES, EnvError, loadEnv } from "../../../src/config/env.ts";

const ENV_EXAMPLE = fileURLToPath(new URL("../../../.env.example", import.meta.url));

/** Lee un archivo .env sencillo: líneas CLAVE=valor, comentarios con # y comillas opcionales. */
function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) throw new Error(`Línea sin "=" en .env.example: ${line}`);
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    values[key] = value.replace(/^(["'])(.*)\1$/, "$2");
  }
  return values;
}

describe(".env.example", () => {
  const example = parseEnvFile(readFileSync(ENV_EXAMPLE, "utf8"));

  it("el esquema expone la lista de variables que valida", () => {
    expect(ENV_VARIABLES).toContain("DATABASE_URL");
    expect(ENV_VARIABLES).toContain("FIREBASE_PROJECT_ID");
    expect(ENV_VARIABLES.length).toBeGreaterThanOrEqual(10);
  });

  it("documenta todas las variables del esquema", () => {
    const missing = ENV_VARIABLES.filter((name) => !(name in example));

    expect(missing).toEqual([]);
  });

  it("no tiene variables que el esquema no conozca", () => {
    const unknown = Object.keys(example).filter((name) => !ENV_VARIABLES.includes(name));

    expect(unknown).toEqual([]);
  });

  const NAMES = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];

  it("sus valores de ejemplo son válidos en cuanto hay credenciales de Firebase", () => {
    expect(() => loadEnv({ ...example, FIREBASE_USE_DEFAULT_CREDENTIALS: "true" })).not.toThrow();
  });

  it("las credenciales de Firebase van vacías: los valores reales los pone quien despliega", () => {
    for (const name of NAMES) expect(example[name]).toBe("");
    expect(example["FIREBASE_USE_DEFAULT_CREDENTIALS"]).toBe("false");
  });

  it("tal cual no arranca: hay que rellenar las credenciales de Firebase", () => {
    let error: unknown;
    try {
      loadEnv(example);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(EnvError);
    expect((error as EnvError).variables).toEqual(NAMES);
  });
});
