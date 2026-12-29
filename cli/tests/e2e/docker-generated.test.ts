import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { findFreePort } from "../../src/ports.ts";
import { processRunner } from "../../src/runner.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";
import { PLAIN_OUTPUT_ENV, stripAnsi } from "./ansi.ts";

/**
 * La imagen Docker de un proyecto GENERADO. `verify` construye la de la maqueta, que no es la misma: al
 * generar, el CLI reescribe el `package.json` (p. ej. `prepare`). Solo hexagonal: el Dockerfile y las
 * reescrituras son iguales en las cuatro arquitecturas.
 *
 * Cada proyecto usa un nombre de proyecto de compose propio y al final borra solo lo suyo.
 */
const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-docker-"));
const cleanups: (() => Promise<unknown>)[] = [];

afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
  rmSync(workspace, { recursive: true, force: true });
});

async function generate(name: string, flags: string[]): Promise<string> {
  const ui = new FakeUi();
  const code = await main(
    ["create", name, "--yes", "--no-git", "--no-install", "--no-database", ...flags],
    {
      prompter: new ScriptedPrompter([]),
      ui,
      runner: processRunner,
      cwd: workspace,
      cliVersion: "0.0.0-e2e",
      findFreePort: () => findFreePort(),
    },
  );
  expect(code, ui.lines.join("\n")).toBe(0);
  return join(workspace, name);
}

/** `docker compose` sobre un proyecto generado, con el perfil de la API. */
function composeOf(project: string, name: string, options: string[], env: Record<string, string>) {
  const run = async (...args: string[]) => {
    const result = await processRunner.run(
      "docker",
      ["compose", "-p", `smoke-${name}`, ...options, "--profile", "app", ...args],
      { cwd: project, env: { ...PLAIN_OUTPUT_ENV, ...env } },
    );
    return { code: result.code, output: stripAnsi(result.output).slice(-4000) };
  };
  cleanups.push(async () => {
    const down = await run("down", "--volumes");
    if (down.code !== 0) console.error(`compose down (${name}):\n${down.output}`);
    // Por nombre: `down --rmi local` no borra las imágenes si solo se construyó y no hay contenedores.
    const images = ["api", "migrate", "web"].map((service) => `smoke-${name}-${service}`);
    await processRunner.run("docker", ["image", "rm", ...images], { cwd: project });
  });
  return run;
}

describe("imagen Docker de un proyecto generado: plano jwt", () => {
  const name = "e2e-docker-jwt";
  let compose: ReturnType<typeof composeOf>;
  let apiPort: number;

  it("build del plano jwt", async () => {
    const project = await generate(name, []);
    // Otro rango: sin argumento devolvería el mismo puerto que se acaba de dar a Postgres.
    apiPort = await findFreePort(3100);
    compose = composeOf(project, name, [], { API_PORT: String(apiPort) });

    const build = await compose("build");
    expect(build.code, build.output).toBe(0);
  });

  it("la API del contenedor recibe la configuración del .env generado", async () => {
    const config = await processRunner.run(
      "docker",
      ["compose", "-p", `smoke-${name}`, "--profile", "app", "config", "--format", "json"],
      { cwd: join(workspace, name), env: { ...PLAIN_OUTPUT_ENV } },
    );
    expect(config.code, config.output.slice(-4000)).toBe(0);
    const json = stripAnsi(config.output);
    const { services } = JSON.parse(json.slice(json.indexOf("{"))) as {
      services: { api: { environment: Record<string, string> } };
    };

    expect(services.api.environment).toMatchObject({
      NODE_ENV: "development",
      CORS_ORIGINS: "",
      TRUST_PROXY: "0",
      PASSWORD_RESET_URL: "http://localhost:5173/reset-password",
      PASSWORD_RESET_LOG_LINK: "true",
      COOKIE_SAME_SITE: "strict",
      PUBLIC_REGISTRATION: "false",
    });
  });

  it("arranca con las migraciones aplicadas y responde en /health/ready", async () => {
    const up = await compose("up", "--detach", "--wait");
    const logs = up.code === 0 ? "" : (await compose("logs")).output;
    expect(up.code, `${up.output}\n${logs}`).toBe(0);

    const response = await fetch(`http://127.0.0.1:${apiPort}/health/ready`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ready" });
  });
});

// Solo se construye: arrancar con Firebase exige credenciales reales.
describe("imagen Docker de un proyecto generado: plano firebase", () => {
  it("build del plano firebase", async () => {
    const name = "e2e-docker-firebase";
    const project = await generate(name, ["--auth", "firebase"]);

    const build = await composeOf(project, name, [], {})("build");
    expect(build.code, build.output).toBe(0);
  });
});

describe("imagen Docker de un proyecto generado: con frontend", () => {
  it("build del monorepo con el .env de backend/", async () => {
    const name = "e2e-docker-mono";
    const project = await generate(name, ["--frontend", "react-vite"]);

    const build = await composeOf(project, name, ["--env-file", "backend/.env"], {})("build");
    expect(build.code, build.output).toBe(0);
  });
});

// Una clave desechable basta para arrancar y rechazar peticiones: no abre ningún proyecto real.
describe("imagen Docker de un proyecto generado: con frontend y Firebase", () => {
  it("build y arranque del monorepo: responde y exige sesión", async () => {
    const name = "e2e-docker-mono-fb";
    const project = await generate(name, ["--auth", "firebase", "--frontend", "react-vite"]);
    const apiPort = await findFreePort(3200);
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const compose = composeOf(project, name, ["--env-file", "backend/.env"], {
      API_PORT: String(apiPort),
      FIREBASE_PROJECT_ID: "e2e-project",
      FIREBASE_CLIENT_EMAIL: "e2e@e2e-project.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: String(privateKey.export({ type: "pkcs8", format: "pem" })),
    });

    const up = await compose("up", "--build", "--detach", "--wait");
    const logs = up.code === 0 ? "" : (await compose("logs")).output;
    expect(up.code, `${up.output}\n${logs}`).toBe(0);

    const api = `http://127.0.0.1:${apiPort}`;
    expect((await fetch(`${api}/health/ready`)).status).toBe(200);
    expect((await fetch(`${api}/auth/me`)).status).toBe(401);
    const preflight = await fetch(`${api}/auth/me`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "GET" },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    // Sin cookies: por eso el frontend con Firebase pide con credentials: "omit".
    expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
  });
});

describe("imagen Docker de un proyecto generado: con Next.js", () => {
  const name = "e2e-docker-next";
  const image = `smoke-${name}-web`;
  let project: string;

  it("build y arranque de la API y la web: la web responde, exige sesión y habla con la API", async () => {
    project = await generate(name, ["--auth", "firebase", "--frontend", "next"]);
    const [apiPort, webPort] = [await findFreePort(3300), await findFreePort(3400)];
    const env = join(project, "frontend/.env");
    writeFileSync(
      env,
      readFileSync(env, "utf8")
        .replace(/^FIREBASE_WEB_API_KEY=$/m, "FIREBASE_WEB_API_KEY=canary-api-key")
        .replace(/^FIREBASE_WEB_AUTH_DOMAIN=$/m, "FIREBASE_WEB_AUTH_DOMAIN=canary-domain")
        .replace(/^FIREBASE_WEB_PROJECT_ID=$/m, "FIREBASE_WEB_PROJECT_ID=canary-project")
        // Obliga a usar el secreto de .env.local: sin él, la web no arrancaría.
        .replace(/^CLIENT_IP_HOPS=0$/m, "CLIENT_IP_HOPS=1"),
    );
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const web = `http://localhost:${webPort}`;
    const compose = composeOf(project, name, ["--env-file", "backend/.env"], {
      API_PORT: String(apiPort),
      WEB_PORT: String(webPort),
      CORS_ORIGINS: web,
      FIREBASE_PROJECT_ID: "e2e-project",
      FIREBASE_CLIENT_EMAIL: "e2e@e2e-project.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: String(privateKey.export({ type: "pkcs8", format: "pem" })),
    });

    const up = await compose("up", "--build", "--detach", "--wait");
    const logs = up.code === 0 ? "" : (await compose("logs")).output;
    expect(up.code, `${up.output}\n${logs}`).toBe(0);

    const at = `http://127.0.0.1:${webPort}`;
    const login = await fetch(`${at}/login`);
    expect(login.status).toBe(200);
    expect(login.headers.get("content-security-policy")).toContain("'strict-dynamic'");
    expect(await login.text()).toContain("canary-api-key");
    const users = await fetch(`${at}/users`, { redirect: "manual" });
    expect([users.status, users.headers.get("location")]).toEqual([
      307,
      `${web}/login?from=%2Fusers`,
    ]);
    // La respuesta es de la API: la web la alcanza, y la API admite la cookie de sesión.
    const session = await fetch(`${at}/api/auth/session`, {
      method: "POST",
      headers: { origin: web, "x-csrf-protection": "1", authorization: "Bearer no-vale" },
    });
    expect(session.status).toBe(401);
  });

  it("la imagen no lleva ningún .env ni sus valores, y no corre como root", async () => {
    const secret = parseEnv(readFileSync(join(project, "frontend/.env.local"), "utf8"))[
      "PROXY_SECRET"
    ] as string;
    const script = [
      "id -u",
      "echo files:$(find /app -name '.env*' -not -path '*/node_modules/*' | wc -l)",
      `echo found:$(grep -rlE '${secret}|canary-(api-key|domain|project)' /app | wc -l)`,
      // Testigo: buscar así sí encuentra lo que está.
      "echo control:$(grep -rl '/api/auth/session' /app/.next | head -1 | wc -l)",
    ].join("; ");
    const inside = await processRunner.run(
      "docker",
      ["run", "--rm", "--entrypoint", "sh", image, "-c", script],
      { cwd: project },
    );
    expect(inside.code, inside.output).toBe(0);
    expect(stripAnsi(inside.output).trim().split(/\s+/)).toEqual([
      "1000",
      "files:0",
      "found:0",
      "control:1",
    ]);
    const history = await processRunner.run(
      "docker",
      ["history", "--no-trunc", "--format", "{{.CreatedBy}}", image],
      { cwd: project },
    );
    expect(history.output).toContain("server.js");
    expect(history.output).not.toContain(secret);
  });

  it("si un .env llega al contexto, la imagen no se construye", async () => {
    const ignore = join(project, "frontend/.dockerignore");
    writeFileSync(ignore, readFileSync(ignore, "utf8").replace(/^\*\*\/\.env.*\n/gm, ""));
    const build = await processRunner.run("docker", ["build", "--progress", "plain", "."], {
      cwd: join(project, "frontend"),
      env: { ...PLAIN_OUTPUT_ENV },
    });
    expect(build.code).not.toBe(0);
    expect(build.output).toContain("There is a .env file in the build context");
  });
});
