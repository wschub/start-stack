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
