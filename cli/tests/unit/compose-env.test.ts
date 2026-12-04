import { describe, expect, it } from "vitest";
import { renderProject } from "../../src/generate.ts";
import { ARCHITECTURES } from "../../src/registry.ts";
import { readTemplate, type Tree } from "../../src/template.ts";
import { applyVariant } from "../../src/variants/layer.ts";

/** Lo que el contenedor de la API toma del `.env` de la carpeta, con los valores de siempre si no está. */
const COMMON = {
  NODE_ENV: "${API_NODE_ENV:-development}",
  CORS_ORIGINS: "${CORS_ORIGINS:-}",
  TRUST_PROXY: "${TRUST_PROXY:-0}",
  PUBLIC_REGISTRATION: "${PUBLIC_REGISTRATION:-false}",
};
const PASSWORDS = {
  PASSWORD_RESET_URL: "${PASSWORD_RESET_URL:-http://localhost:5173/reset-password}",
  PASSWORD_RESET_LOG_LINK: "${PASSWORD_RESET_LOG_LINK:-false}",
  COOKIE_SAME_SITE: "${COOKIE_SAME_SITE:-strict}",
};

/** Variables del esquema de Firebase que el compose NO toma tal cual del `.env`, y por qué. */
const NOT_FROM_DOTENV: Record<string, string> = {
  DATABASE_URL: "la arma el compose: dentro de su red la base es postgres:5432",
  NODE_ENV: "sale de API_NODE_ENV, para que el .env local no ponga el contenedor en producción",
  PORT: "fijo dentro del contenedor; el puerto de fuera es API_PORT",
  LOG_LEVEL: "el contenedor usa el valor por defecto del esquema",
  SETTINGS_CACHE_TTL_SECONDS: "el contenedor usa el valor por defecto del esquema",
};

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

/** Una variable llega del `.env` si el compose la pasa con su mismo nombre: `${NOMBRE:-…}`. */
const fromDotenv = (environment: Record<string, string>, name: string): boolean =>
  environment[name]?.startsWith(`\${${name}:-`) ?? false;

describe.each(ARCHITECTURES)("compose y .env generados, %s", (architecture) => {
  const render = (auth: "jwt" | "firebase", docker = true) =>
    renderProject(
      auth === "jwt"
        ? readTemplate(architecture)
        : applyVariant(readTemplate(architecture), "firebase", architecture),
      {
        name: "shop-api",
        architecture,
        docker,
        dbPort: 55440,
        cliVersion: "1.2.3",
        jwtSecret: "s".repeat(64),
      },
    );

  it("jwt: la API del contenedor recibe la configuración de despliegue", () => {
    const environment = apiEnvironment(text(render("jwt"), "docker-compose.yml"));

    expect(environment).toMatchObject({ ...COMMON, ...PASSWORDS });
  });

  it("firebase: recibe la suya, sin las variables de contraseñas ni de cookie", () => {
    const environment = apiEnvironment(text(render("firebase"), "docker-compose.yml"));

    expect(environment).toMatchObject(COMMON);
    for (const name of Object.keys(PASSWORDS)) expect(environment).not.toHaveProperty(name);
  });

  it("firebase: se leen del esquema las mismas variables que documenta .env.example", () => {
    const tree = render("firebase");
    const documented = [...text(tree, ".env.example").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
      (match) => match[1],
    );

    expect(schemaVariables(tree).sort()).toEqual(documented.sort());
  });

  it("firebase: el contenedor toma del .env todas las variables del esquema, salvo las excepciones", () => {
    const tree = render("firebase");
    const environment = apiEnvironment(text(tree, "docker-compose.yml"));

    const missing = schemaVariables(tree).filter(
      (name) => !(name in NOT_FROM_DOTENV) && !fromDotenv(environment, name),
    );

    expect(missing).toEqual([]);
  });

  it("firebase: cada excepción sigue siendo una variable del esquema que no llega del .env", () => {
    const tree = render("firebase");
    const environment = apiEnvironment(text(tree, "docker-compose.yml"));
    const variables = schemaVariables(tree);

    const stale = Object.keys(NOT_FROM_DOTENV).filter(
      (name) => !variables.includes(name) || fromDotenv(environment, name),
    );

    expect(stale).toEqual([]);
  });

  it("firebase: sin nada en el .env, las variables FIREBASE_* valen lo mismo que en el esquema", () => {
    const environment = apiEnvironment(text(render("firebase"), "docker-compose.yml"));

    expect(environment).toMatchObject({
      FIREBASE_USE_DEFAULT_CREDENTIALS: "${FIREBASE_USE_DEFAULT_CREDENTIALS:-false}",
      FIREBASE_PROJECT_ID: "${FIREBASE_PROJECT_ID:-}",
      FIREBASE_CLIENT_EMAIL: "${FIREBASE_CLIENT_EMAIL:-}",
      FIREBASE_PRIVATE_KEY: "${FIREBASE_PRIVATE_KEY:-}",
      FIREBASE_CHECK_REVOKED: "${FIREBASE_CHECK_REVOKED:-false}",
      FIREBASE_REQUIRE_EMAIL_VERIFIED: "${FIREBASE_REQUIRE_EMAIL_VERIFIED:-false}",
    });
  });

  it.each(["jwt", "firebase"] as const)(
    "%s: el compose avisa de que no es de producción",
    (auth) => {
      for (const docker of [true, false]) {
        expect(text(render(auth, docker), "docker-compose.yml")).toMatch(
          /^# Para desarrollo y pruebas locales\. NO es una plantilla de producción/,
        );
      }
    },
  );

  it("el .env local generado enciende el enlace de recuperación en el log (solo jwt)", () => {
    expect(text(render("jwt"), ".env")).toContain("\nPASSWORD_RESET_LOG_LINK=true\n");
    expect(text(render("firebase"), ".env")).not.toContain("PASSWORD_RESET_LOG_LINK");
  });
});
