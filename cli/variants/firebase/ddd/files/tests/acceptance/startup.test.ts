import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Un entorno mínimo: nada heredado, ni credenciales de gcloud del equipo. */
const base = {
  PATH: process.env["PATH"],
  HOME: "/nonexistent",
  DATABASE_URL: "postgresql://nadie:nada@127.0.0.1:1/ninguna",
  PORT: "39871",
};

/** Credenciales del entorno pedidas, pero sin ninguna que usar (no sale a la red). */
const withoutCredentials = {
  ...base,
  FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
  GOOGLE_APPLICATION_CREDENTIALS: "/nonexistent/credenciales.json",
};

const ADMIN = ["--email", "ana@example.com", "--first-name", "Ana", "--last-name", "Gómez"];

function run(script: string, env: Record<string, string | undefined>, args: string[] = []) {
  const result = spawnSync(process.execPath, ["--import", "tsx", script, ...args], {
    cwd: ROOT,
    env: env as NodeJS.ProcessEnv,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("arranque sin credenciales de Firebase utilizables", { timeout: 60_000 }, () => {
  it("sin las variables, la API no arranca y dice cuáles faltan y dónde obtenerlas", () => {
    const { status, output } = run("src/main.ts", base);

    expect(status).toBe(1);
    expect(output).toContain("FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY");
    expect(output).toContain("Generate new private key");
    expect(output).not.toContain("API listening");
  });

  it("con una clave ilegible, la API no arranca y no la imprime", () => {
    const { status, output } = run("src/main.ts", {
      ...base,
      FIREBASE_PROJECT_ID: "mi-proyecto",
      FIREBASE_CLIENT_EMAIL: "cuenta@mi-proyecto.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: "esto-no-es-una-clave-privada",
    });

    expect(status).toBe(1);
    expect(output).toContain("FIREBASE_PRIVATE_KEY");
    expect(output).not.toContain("esto-no-es");
    expect(output).not.toContain("API listening");
  });

  it("con las credenciales del entorno activadas y sin ninguna, la API no arranca", () => {
    const { status, output } = run("src/main.ts", withoutCredentials);

    expect(status).toBe(1);
    expect(output).toContain("FIREBASE_USE_DEFAULT_CREDENTIALS");
    expect(output).toContain("gcloud auth application-default login");
    expect(output).not.toContain("API listening");
  });

  it("admin:create falla con el mismo mensaje, antes de tocar la base de datos", () => {
    const env = { ...withoutCredentials, ADMIN_PASSWORD: "una-clave-bastante-larga" };

    const { status, output } = run("src/cli/create-admin.ts", env, ADMIN);

    expect(status).toBe(1);
    expect(output).toContain("gcloud auth application-default login");
    expect(output).not.toContain("database");
  });

  it("admin:create sin las variables dice cuáles faltan", () => {
    const { status, output } = run("src/cli/create-admin.ts", base, ADMIN);

    expect(status).toBe(1);
    expect(output).toContain("FIREBASE_PRIVATE_KEY");
    expect(output).toContain("Generate new private key");
  });
});
