import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { renderProject } from "../../src/generate.ts";
import type { PatternId } from "../../src/patterns/pattern.ts";
import { checkPatterns } from "../../src/patterns/rules.ts";
import { applyPatternsToTree } from "../../src/patterns/tree.ts";
import { type Architecture, ARCHITECTURES } from "../../src/registry.ts";
import { readTemplate, type Tree } from "../../src/template.ts";
import { applyVariant } from "../../src/variants/layer.ts";
import { dependencies, FakeUi } from "./helpers.ts";

/** Lo que el contenedor de la API toma del `.env` de la carpeta, con los valores de siempre si no está. */
const COMMON = {
  NODE_ENV: "${API_NODE_ENV:-development}",
  CORS_ORIGINS: "${CORS_ORIGINS:-}",
  TRUST_PROXY: "${TRUST_PROXY:-0}",
  PROXY_SECRET: "${PROXY_SECRET:-}",
  PUBLIC_REGISTRATION: "${PUBLIC_REGISTRATION:-false}",
};
const PASSWORDS = {
  PASSWORD_RESET_URL: "${PASSWORD_RESET_URL:-http://localhost:5173/reset-password}",
  PASSWORD_RESET_LOG_LINK: "${PASSWORD_RESET_LOG_LINK:-false}",
  COOKIE_SAME_SITE: "${COOKIE_SAME_SITE:-strict}",
};

/**
 * Las ÚNICAS variables del esquema de entorno que el compose no toma tal cual del `.env`. Cualquier otra que
 * se añada al esquema (una maqueta, la capa de Firebase o un patrón) tiene que pasarla el compose.
 */
const NOT_FROM_DOTENV: Record<string, string> = {
  // La arma el compose: dentro de su red la base es postgres:5432, no la dirección del .env.
  DATABASE_URL: "la arma el compose",
  // Sale de API_NODE_ENV, para que el .env de desarrollo no decida el modo del contenedor.
  NODE_ENV: "sale de API_NODE_ENV",
  // Fijo dentro del contenedor (el del esquema, 3000); el puerto de fuera es API_PORT.
  PORT: "fijo dentro del contenedor",
};

/** Con qué se queda el contenedor si el .env no dice nada: lo mismo que el esquema. */
const SETTINGS_DEFAULTS = {
  LOG_LEVEL: "${LOG_LEVEL:-info}",
  SETTINGS_CACHE_TTL_SECONDS: "${SETTINGS_CACHE_TTL_SECONDS:-5}",
};
const TOKEN_DEFAULTS = {
  ACCESS_TOKEN_EXPIRATION_TIME: "${ACCESS_TOKEN_EXPIRATION_TIME:-60m}",
  REFRESH_TOKEN_EXPIRATION_TIME: "${REFRESH_TOKEN_EXPIRATION_TIME:-7d}",
  PASSWORD_RESET_EXPIRATION_TIME: "${PASSWORD_RESET_EXPIRATION_TIME:-30m}",
  JWT_ISSUER: "${JWT_ISSUER:-shop-api}",
  JWT_AUDIENCE: "${JWT_AUDIENCE:-shop-api-api}",
};
const OUTBOX_DEFAULTS = {
  OUTBOX_WORKER: "${OUTBOX_WORKER:-true}",
  OUTBOX_POLL_INTERVAL_MS: "${OUTBOX_POLL_INTERVAL_MS:-2000}",
  OUTBOX_BATCH_SIZE: "${OUTBOX_BATCH_SIZE:-50}",
  OUTBOX_MAX_ATTEMPTS: "${OUTBOX_MAX_ATTEMPTS:-10}",
};

type Auth = "jwt" | "firebase";

async function render(
  architecture: Architecture,
  auth: Auth,
  patterns: readonly PatternId[] = [],
  docker = true,
): Promise<Tree> {
  let template = readTemplate(architecture);
  if (auth === "firebase") template = applyVariant(template, "firebase", architecture);
  await applyPatternsToTree(template, patterns, architecture, new Date("2026-12-04T10:00:00Z"));
  return renderProject(template, {
    name: "shop-api",
    architecture,
    docker,
    dbPort: 55440,
    cliVersion: "1.2.3",
    jwtSecret: "s".repeat(64),
  });
}

const PATTERN_SETS: readonly (readonly PatternId[])[] = [[], ["outbox"], ["outbox", "cqrs"]];

const combinations = (architecture: Architecture) =>
  (["jwt", "firebase"] as const).flatMap((auth) =>
    PATTERN_SETS.filter(
      (patterns) => checkPatterns(patterns, { architecture, type: "monolith" }).length === 0,
    ).map((patterns) => ({ auth, patterns, label: [auth, ...patterns].join(" + ") })),
  );

const text = (tree: Tree, path: string): string => {
  const content = tree.get(path);
  if (!content) throw new Error(`${path} is missing`);
  return content.toString("utf8");
};

/** Variables del bloque `environment` del servicio `api`. */
function apiEnvironment(compose: string): Record<string, string> {
  const api = compose.slice(compose.indexOf("\n  api:\n"));
  const block = /\n {4}environment:\n((?: {6}.*\n)+)/.exec(api)?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/^ {6}([A-Z_]+): (.*)$/gm)].map((match) => [match[1], match[2]]),
  );
}

/** Nombres de las variables que valida el esquema de entorno del proyecto (src/config/env.ts). */
function schemaVariables(tree: Tree): string[] {
  const body = /\nconst schema = z\.object\(\{\n([\s\S]*?)\n\}\);/.exec(
    text(tree, "src/config/env.ts"),
  )?.[1];
  return [...(body ?? "").matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)].map((match) => match[1] ?? "");
}

/**
 * Una variable llega del `.env` si el compose la pasa con su mismo nombre: con valor por defecto (`${NOMBRE:-…}`)
 * u obligatoria (`${NOMBRE:?…}`).
 */
const fromDotenv = (environment: Record<string, string>, name: string): boolean =>
  new RegExp(`^\\$\\{${name}:[-?]`).test(environment[name] ?? "");

describe.each(ARCHITECTURES)("compose y .env generados, %s", (architecture) => {
  it("jwt: la API del contenedor recibe la configuración de despliegue", async () => {
    const environment = apiEnvironment(
      text(await render(architecture, "jwt"), "docker-compose.yml"),
    );

    expect(environment).toMatchObject({
      ...COMMON,
      ...PASSWORDS,
      ...SETTINGS_DEFAULTS,
      ...TOKEN_DEFAULTS,
    });
  });

  it("firebase: recibe la suya, sin las variables de contraseñas, de cookie ni de JWT", async () => {
    const environment = apiEnvironment(
      text(await render(architecture, "firebase"), "docker-compose.yml"),
    );

    expect(environment).toMatchObject({ ...COMMON, ...SETTINGS_DEFAULTS });
    for (const name of Object.keys({ ...PASSWORDS, ...TOKEN_DEFAULTS })) {
      expect(environment).not.toHaveProperty(name);
    }
  });

  describe.each(combinations(architecture))("$label", ({ auth, patterns }) => {
    it("se leen del esquema las mismas variables que documenta .env.example", async () => {
      const tree = await render(architecture, auth, patterns);
      const documented = [...text(tree, ".env.example").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
        (match) => match[1],
      );

      expect(schemaVariables(tree).sort()).toEqual(documented.sort());
    });

    it("el contenedor toma del .env todas las variables del esquema, salvo las excepciones", async () => {
      const tree = await render(architecture, auth, patterns);
      const environment = apiEnvironment(text(tree, "docker-compose.yml"));

      const missing = schemaVariables(tree).filter(
        (name) => !(name in NOT_FROM_DOTENV) && !fromDotenv(environment, name),
      );

      expect(missing).toEqual([]);
    });

    it("cada excepción sigue siendo una variable del esquema que no llega del .env", async () => {
      const tree = await render(architecture, auth, patterns);
      const environment = apiEnvironment(text(tree, "docker-compose.yml"));
      const variables = schemaVariables(tree);

      const stale = Object.keys(NOT_FROM_DOTENV).filter(
        (name) => !variables.includes(name) || fromDotenv(environment, name),
      );

      expect(stale).toEqual([]);
    });

    it("las variables del patrón valen sin .env lo mismo que en el esquema", async () => {
      const environment = apiEnvironment(
        text(await render(architecture, auth, patterns), "docker-compose.yml"),
      );

      if (patterns.includes("outbox")) expect(environment).toMatchObject(OUTBOX_DEFAULTS);
      else expect(environment).not.toHaveProperty("OUTBOX_WORKER");
    });

    it("sin Docker se genera igual, sin servicio api ni marcador suelto", async () => {
      const compose = text(await render(architecture, auth, patterns, false), "docker-compose.yml");

      expect(compose).not.toContain("\n  api:\n");
      expect(compose).not.toContain("start-stack:compose-env");
      expect(compose).not.toContain("OUTBOX_");
    });
  });

  it("firebase: sin nada en el .env, las variables FIREBASE_* valen lo mismo que en el esquema", async () => {
    const environment = apiEnvironment(
      text(await render(architecture, "firebase"), "docker-compose.yml"),
    );

    expect(environment).toMatchObject({
      FIREBASE_USE_DEFAULT_CREDENTIALS: "${FIREBASE_USE_DEFAULT_CREDENTIALS:-false}",
      FIREBASE_PROJECT_ID: "${FIREBASE_PROJECT_ID:-}",
      FIREBASE_CLIENT_EMAIL: "${FIREBASE_CLIENT_EMAIL:-}",
      FIREBASE_PRIVATE_KEY: "${FIREBASE_PRIVATE_KEY:-}",
      FIREBASE_CHECK_REVOKED: "${FIREBASE_CHECK_REVOKED:-false}",
      FIREBASE_REQUIRE_EMAIL_VERIFIED: "${FIREBASE_REQUIRE_EMAIL_VERIFIED:-false}",
      SESSION_COOKIE_ENABLED: "${SESSION_COOKIE_ENABLED:-false}",
      SESSION_COOKIE_TTL_SECONDS: "${SESSION_COOKIE_TTL_SECONDS:-432000}",
    });
  });

  it.each(["jwt", "firebase"] as const)(
    "%s: el compose avisa de que no es de producción",
    async (auth) => {
      for (const docker of [true, false]) {
        expect(text(await render(architecture, auth, [], docker), "docker-compose.yml")).toMatch(
          /^# Para desarrollo y pruebas locales\. NO es una plantilla de producción/,
        );
      }
    },
  );

  it("el .env local generado enciende el enlace de recuperación en el log (solo jwt)", async () => {
    expect(text(await render(architecture, "jwt"), ".env")).toContain(
      "\nPASSWORD_RESET_LOG_LINK=true\n",
    );
    expect(text(await render(architecture, "firebase"), ".env")).not.toContain(
      "PASSWORD_RESET_LOG_LINK",
    );
  });
});

describe.each(ARCHITECTURES)("add pattern y el compose, %s", (architecture) => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "start-stack-compose-"));
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  async function createAndAdd(extra: readonly string[]): Promise<string> {
    const base = ["create", "shop-api", "-y", "--architecture", architecture];
    await main([...base, "--no-git", "--no-install", ...extra], dependencies({ cwd }));
    const project = join(cwd, "shop-api");
    const ui = new FakeUi();
    const code = await main(["add", "pattern", "outbox"], dependencies({ cwd: project, ui }));
    expect(code, ui.lines.join("\n")).toBe(0);
    return project;
  }

  it("pasa al contenedor las variables del patrón", async () => {
    const project = await createAndAdd([]);

    const compose = readFileSync(join(project, "docker-compose.yml"), "utf8");
    expect(apiEnvironment(compose)).toMatchObject(OUTBOX_DEFAULTS);
  });

  it("en un proyecto sin Docker se aplica igual y no toca el compose", async () => {
    const project = await createAndAdd(["--no-docker"]);

    expect(readFileSync(join(project, "docker-compose.yml"), "utf8")).not.toContain("OUTBOX_");
    expect(readFileSync(join(project, ".env.example"), "utf8")).toContain("OUTBOX_WORKER=true");
  });

  it("con frontend, escribe en el compose de la raíz", async () => {
    const project = await createAndAdd(["--frontend", "react-vite"]);

    const compose = readFileSync(join(project, "docker-compose.yml"), "utf8");
    expect(apiEnvironment(compose)).toMatchObject(OUTBOX_DEFAULTS);
    expect(existsSync(join(project, "backend/docker-compose.yml"))).toBe(false);
  });
});
