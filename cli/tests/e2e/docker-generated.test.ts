import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { gunzipSync } from "node:zlib";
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

/**
 * Cuántos blobs de la imagen contienen cada texto. Mira todas las capas, también lo que una capa posterior borra, y la
 * configuración con el historial: no basta con buscar dentro del contenedor, que solo enseña el resultado final.
 */
async function blobsWith(image: string, texts: Record<string, string>) {
  const folder = mkdtempSync(join(workspace, "image-"));
  const docker = async (command: string, ...args: string[]) => {
    const { code, output } = await processRunner.run(command, args, { cwd: folder });
    expect(code, output).toBe(0);
  };
  await docker("docker", "save", "--output", "image.tar", image);
  await docker("tar", "-xf", "image.tar");
  const [manifest] = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8")) as [
    { Config: string; Layers: string[] },
  ];
  const found = Object.fromEntries(Object.keys(texts).map((name) => [name, 0]));
  const blobs = readdirSync(join(folder, "blobs/sha256")).map((file) => `blobs/sha256/${file}`);
  expect(blobs).toEqual(expect.arrayContaining([manifest.Config, ...manifest.Layers]));
  for (const blob of blobs) {
    const raw = readFileSync(join(folder, blob));
    const content = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
    // Una capa sin comprimir es un tar: con otro formato, no encontrar nada no diría nada.
    if (manifest.Layers.includes(blob))
      expect(content.toString("latin1", 257, 262), blob).toBe("ustar");
    for (const [name, text] of Object.entries(texts)) {
      if (content.includes(text)) found[name] = (found[name] ?? 0) + 1;
    }
  }
  rmSync(folder, { recursive: true, force: true });
  return { layers: manifest.Layers.length, found };
}

describe("imagen Docker de un proyecto generado: con Next.js", () => {
  /** Uno distinto en cada ejecución: no puede coincidir con nada que ya estuviera. */
  const sentinel = `centinela${randomBytes(24).toString("hex")}`;
  const productionSentinel = `centinela${randomBytes(24).toString("hex")}`;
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
        .replace(/^FIREBASE_WEB_API_KEY=$/m, `FIREBASE_WEB_API_KEY=${sentinel}`)
        .replace(/^FIREBASE_WEB_AUTH_DOMAIN=$/m, "FIREBASE_WEB_AUTH_DOMAIN=e2e.example.com")
        .replace(/^FIREBASE_WEB_PROJECT_ID=$/m, "FIREBASE_WEB_PROJECT_ID=e2e-project")
        // Obliga a usar el secreto de .env.local: sin él, la web no arrancaría.
        .replace(/^CLIENT_IP_HOPS=0$/m, "CLIENT_IP_HOPS=1"),
    );
    // Next.js también copiaría este al resultado de la compilación.
    writeFileSync(join(project, "frontend/.env.production"), `OTRO=${productionSentinel}\n`);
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
    // El valor del .env se usa de verdad, pero llega al arrancar.
    expect(await login.text()).toContain(sentinel);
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

  it("la imagen final no tiene ningún .env y no corre como root", async () => {
    const script = "id -u; find / -xdev -name '.env*' -not -path '/proc/*' 2>/dev/null";
    const inside = await processRunner.run(
      "docker",
      ["run", "--rm", "--entrypoint", "sh", image, "-c", script],
      { cwd: project },
    );
    expect(stripAnsi(inside.output).trim()).toBe("1000");
  });

  it("ningún valor de los .env de la compilación está en ninguna capa de la imagen", async () => {
    const local = parseEnv(readFileSync(join(project, "frontend/.env.local"), "utf8"));
    const secret = String(local["PROXY_SECRET"]);
    expect(secret.length).toBeGreaterThanOrEqual(43);
    const texts = {
      ".env": sentinel,
      ".env.production": productionSentinel,
      ".env.local": secret,
      // Testigo: esto sí está en la web compilada.
      código: "/api/auth/session",
    };

    const clean = await blobsWith(image, texts);
    expect(clean.found).toEqual({
      ".env": 0,
      ".env.production": 0,
      ".env.local": 0,
      código: expect.any(Number),
    });
    expect(clean.found["código"]).toBeGreaterThan(0);

    // Testigo: la misma imagen con el .env copiado en una capa y borrado en la siguiente. El contenedor ya no lo enseña.
    const context = join(workspace, "leak");
    mkdirSync(context);
    writeFileSync(join(context, "leak"), readFileSync(join(project, "frontend/.env")));
    writeFileSync(
      join(context, "Dockerfile"),
      `FROM ${image}\nUSER root\nCOPY leak /app/.env\nRUN rm /app/.env\n`,
    );
    const leaky = `${image}-leak`;
    const build = await processRunner.run("docker", ["build", "--tag", leaky, "."], {
      cwd: context,
      env: { ...PLAIN_OUTPUT_ENV },
    });
    cleanups.unshift(() => processRunner.run("docker", ["image", "rm", leaky], { cwd: workspace }));
    expect(build.code, build.output).toBe(0);
    const leaked = await blobsWith(leaky, texts);
    expect(leaked.found[".env"]).toBe(1);
    expect(leaked.layers).toBe(clean.layers + 2);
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
