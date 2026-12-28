import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import {
  BACKEND_FOLDER,
  backendEnvFor,
  composeMonorepo,
  FRONTEND_INFO,
  PROXY_SECRET_VARIABLE,
  readFrontendTemplate,
  renderFrontend,
  shareProxySecret,
} from "../../src/frontend.ts";
import { renderProject } from "../../src/generate.ts";
import { CLI_ROOT, readTemplate, type Tree } from "../../src/template.ts";
import { ARCHITECTURES } from "../../src/registry.ts";
import { applyFrontendVariant, applyVariant } from "../../src/variants/layer.ts";

const text = (tree: Tree, path: string): string => {
  const content = tree.get(path);
  if (!content) throw new Error(`${path} is missing`);
  return content.toString("utf8");
};

const PROXY_SECRET = "p".repeat(64);
const info = FRONTEND_INFO["react-vite"];
const web = (name = "shop-web") =>
  renderFrontend(readFrontendTemplate("react-vite"), { name, mockup: info.mockup });
const api = (architecture: (typeof ARCHITECTURES)[number], docker = true) =>
  renderProject(readTemplate(architecture), {
    name: "shop",
    architecture,
    docker,
    dbPort: 55440,
    cliVersion: "1.2.3",
    jwtSecret: "s".repeat(64),
  });
const compose = (architecture: (typeof ARCHITECTURES)[number], docker = true) =>
  composeMonorepo(api(architecture, docker), web(), {
    name: "shop",
    frontend: "react-vite",
    auth: "jwt",
    docker,
    proxySecret: PROXY_SECRET,
  });

describe("backendEnvFor", () => {
  // Next.js todavía no se genera: su ficha se simula para que la regla ya esté probada.
  const next = { mockup: "next-mockup", folder: "frontend", port: 3001, sessionCookie: true };
  const env = (architecture: (typeof ARCHITECTURES)[number], auth: "jwt" | "firebase") => {
    const base = readTemplate(architecture);
    return text(auth === "jwt" ? base : applyVariant(base, auth, architecture), ".env.example");
  };

  it.each(ARCHITECTURES)("%s: con Next.js y Firebase enciende la cookie de sesión", (arch) => {
    const result = backendEnvFor(env(arch, "firebase"), next, "firebase");

    expect(result).toMatch(/^SESSION_COOKIE_ENABLED=true$/m);
    expect(result).toMatch(/^CORS_ORIGINS=http:\/\/localhost:3001$/m);
  });

  it("con React, o con JWT, no la enciende", () => {
    expect(backendEnvFor(env("hexagonal", "firebase"), info, "firebase")).toMatch(
      /^SESSION_COOKIE_ENABLED=false$/m,
    );
    expect(backendEnvFor(env("hexagonal", "jwt"), next, "jwt")).not.toContain("SESSION_COOKIE");
  });

  it("si la plantilla ya no trae la variable, falla en vez de callarse", () => {
    expect(() => backendEnvFor("CORS_ORIGINS=\n", next, "firebase")).toThrow(
      "SESSION_COOKIE_ENABLED",
    );
  });
});

describe("shareProxySecret", () => {
  // La ficha de Next.js, simulada: todavía no se genera.
  const next = { mockup: "next-mockup", folder: "web", port: 3001, proxySecret: true };

  it("con Next.js, el mismo en backend/.env y en .env.local del frontend, y en ningún otro archivo", () => {
    const tree = compose("hexagonal");
    shareProxySecret(tree, next, PROXY_SECRET);

    const holders = [...tree].filter(([, content]) => content.includes(PROXY_SECRET));
    expect(holders.map(([path]) => path).sort()).toEqual(["backend/.env", "web/.env.local"]);
    for (const [path] of holders) {
      expect(parseEnv(text(tree, path))["PROXY_SECRET"]).toBe(PROXY_SECRET);
    }
    expect(text(tree, "backend/.env.example")).toMatch(/^PROXY_SECRET=$/m);
  });

  it.each(ARCHITECTURES)("%s: git ignora los dos archivos", (architecture) => {
    const dir = mkdtempSync(join(tmpdir(), "start-stack-ignore-"));
    try {
      const tree = compose(architecture);
      for (const path of [".gitignore", "backend/.gitignore", "frontend/.gitignore"]) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text(tree, path));
      }
      execFileSync("git", ["init", "-q"], { cwd: dir });
      const paths = ["backend/.env", "frontend/.env.local", "backend/.env.example"];
      const ignored = execFileSync("git", ["check-ignore", ...paths], {
        cwd: dir,
        encoding: "utf8",
      });

      expect(ignored.trim().split("\n")).toEqual(paths.slice(0, 2));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("el nombre no es público, y ninguna maqueta usa una versión pública", () => {
    const publicSecret = /\b(NEXT_PUBLIC|VITE)_\w*SECRET/;
    expect(PROXY_SECRET_VARIABLE).toBe("PROXY_SECRET");
    expect("NEXT_PUBLIC_PROXY_SECRET").toMatch(publicSecret);

    // Todas las carpetas *-mockup del repositorio: next-mockup quedará cubierta en cuanto exista.
    const repo = join(CLI_ROOT, "..");
    const files = execFileSync("git", ["ls-files", "-z", "--", "*-mockup/*"], {
      cwd: repo,
      encoding: "utf8",
    })
      .split("\0")
      .filter((file) => file !== "" && existsSync(join(repo, file)));
    expect(files.length).toBeGreaterThan(500);
    expect(
      files.filter((file) => publicSecret.test(readFileSync(join(repo, file), "utf8"))),
    ).toEqual([]);
  });
});

describe("plantilla del frontend (front-mockup)", () => {
  const original = readTemplate("hexagonal") && readFrontendTemplate("react-vite");

  it("trae el proyecto de Vite con su lockfile, sus pruebas y sus hooks", () => {
    for (const path of [
      "package.json",
      "package-lock.json",
      "index.html",
      "vite.config.ts",
      "src/main.tsx",
      "components.json",
      "shadcn.lock.json",
      "src/components/ui/button.tsx",
      "tests/app.test.tsx",
      ".husky/pre-commit",
      ".env.example",
    ]) {
      expect(original.has(path), path).toBe(true);
    }
  });

  /**
   * Prueba de oro del frontend: generar con el nombre de la maqueta debe dar la maqueta, salvo lo que cambia
   * a propósito para que el proyecto sea una carpeta del repositorio generado (hooks y script `prepare`) y el
   * `.env` listo para desarrollar.
   */
  it("generar con el nombre de la maqueta reproduce la maqueta, salvo lo previsto", () => {
    const tree = renderFrontend(original, { name: info.mockup, mockup: info.mockup });

    const different = [...original.keys()].filter(
      (path) => !tree.get(path)?.equals(original.get(path) ?? Buffer.alloc(0)),
    );
    const added = [...tree.keys()].filter((path) => !original.has(path));

    expect(different.sort()).toEqual([".husky/pre-commit", ".husky/pre-push", "package.json"]);
    expect(added).toEqual([".env"]);
  });

  it("renombra el paquete y el lockfile y no deja rastro de la maqueta", () => {
    const tree = web("shop-web");

    expect(JSON.parse(text(tree, "package.json")).name).toBe("shop-web");
    expect(JSON.parse(text(tree, "package-lock.json")).name).toBe("shop-web");
    const leftovers = [...tree.entries()].filter(
      ([path, content]) => path !== "package-lock.json" && content.includes("front-mockup"),
    );
    expect(leftovers.map(([path]) => path)).toEqual([]);
  });

  it("el nombre del proyecto llega al título y a APP_NAME (el sidebar lo lee de ahí)", () => {
    const tree = web("shop-web");

    expect(text(tree, "index.html")).toContain("<title>shop-web</title>");
    expect(text(tree, "src/config.ts")).toContain('APP_NAME = "shop-web"');
  });

  it("al renombrar, lo copiado de shadcn/ui sigue coincidiendo con las huellas de shadcn.lock.json", () => {
    const tree = web("shop-web");
    const lock = JSON.parse(text(tree, "shadcn.lock.json")) as { files: Record<string, string> };

    expect(Object.keys(lock.files).length).toBeGreaterThan(15);
    for (const [path, hash] of Object.entries(lock.files)) {
      const content = tree.get(path);
      expect(content, path).toBeDefined();
      expect(
        createHash("sha256")
          .update(content ?? "")
          .digest("hex"),
        path,
      ).toBe(hash);
    }
  });
});

describe.each(ARCHITECTURES)("proyecto con frontend: %s", (architecture) => {
  const tree = compose(architecture);

  it("el backend va a backend/ y el frontend a frontend/; en la raíz, lo que es de todo el repositorio", () => {
    const roots = [...tree.keys()].filter((path) => !path.includes("/")).sort();
    expect(roots).toEqual([
      ".gitignore",
      ".scaffold.json",
      "README.en.md",
      "README.md",
      "docker-compose.yml",
    ]);
    expect([...tree.keys()].filter((path) => path.startsWith(".github/")).sort()).toEqual([
      ".github/dependabot.yml",
      ".github/workflows/ci.yml",
    ]);
    expect(tree.has(".husky/pre-commit") && tree.has(".husky/pre-push")).toBe(true);
    for (const path of [
      "package.json",
      "src/composition.ts",
      "prisma/schema.prisma",
      ".env",
      "Dockerfile",
    ]) {
      expect(tree.has(`backend/${path}`), path).toBe(true);
      expect(tree.has(path), path).toBe(false);
    }
    for (const path of ["package.json", "src/main.tsx", ".env", "vite.config.ts"]) {
      expect(tree.has(`frontend/${path}`), path).toBe(true);
    }
    expect(tree.has("backend/.gitignore") && tree.has("frontend/.gitignore")).toBe(true);
    // Cada carpeta conserva su documentación en español y en inglés.
    for (const folder of ["backend", "frontend"]) {
      expect(tree.has(`${folder}/README.md`) && tree.has(`${folder}/README.en.md`), folder).toBe(
        true,
      );
    }
  });

  it("el manifiesto de la raíz apunta al backend con apps[0].path y describe el frontend", () => {
    const manifest = JSON.parse(text(tree, ".scaffold.json"));

    expect(manifest.apps[0]).toMatchObject({
      name: "api",
      kind: "backend",
      path: "backend",
      architecture,
    });
    expect(manifest.apps[1]).toMatchObject({
      name: "web",
      kind: "frontend",
      path: "frontend",
      framework: "react-vite",
    });
  });

  it("los hooks de la raíz entran en cada carpeta y los dos proyectos instalan husky desde la raíz", () => {
    expect(text(tree, ".husky/pre-commit")).toMatch(/^cd backend\n.*\ncd \.\.\/frontend\n.*\n$/);
    expect(text(tree, ".husky/pre-push")).toMatch(
      /^cd backend\n.*\ncd \.\.\/frontend\nnpm run build\n$/,
    );
    for (const folder of ["backend", "frontend"]) {
      expect(JSON.parse(text(tree, `${folder}/package.json`)).scripts.prepare).toBe(
        // «|| true»: en la imagen de producción (npm ci --omit=dev) husky no está instalado.
        "cd .. && husky || true",
      );
    }
  });

  it("el compose de la raíz construye con el contexto de backend/ y explica dónde está el .env", () => {
    const compose = text(tree, "docker-compose.yml");

    expect(compose).toContain("context: ./backend");
    expect(compose).toContain("docker compose --env-file backend/.env --profile app");
  });

  // compose interpola el archivo entero en todos los comandos: un `${VAR:?}` hace fallar hasta `down` cuando
  // el .env no está en la raíz. La API ya se niega a arrancar sin el secreto.
  it("el compose de la raíz no exige variables al interpolar (down y ps funcionan sin --env-file)", () => {
    const compose = text(tree, "docker-compose.yml");

    expect(compose).not.toContain(":?");
    expect(compose).toContain("JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:-}");
  });

  // Sin --env-file el up devuelve 0 y la API sale: ningún comando del README puede omitirlo.
  it("los README del backend usan el perfil app siempre con --env-file backend/.env", () => {
    for (const readme of ["backend/README.md", "backend/README.en.md"]) {
      const content = text(tree, readme);

      expect(content, readme).toContain(
        "docker compose --env-file backend/.env --profile app up -d --build",
      );
      expect(content, readme).not.toContain("docker compose --profile app");
    }
  });

  it("la CI de la raíz usa working-directory para el backend y añade el trabajo del frontend", () => {
    const ci = text(tree, ".github/workflows/ci.yml");

    expect(ci).toContain("defaults:\n  run:\n    working-directory: backend");
    expect(ci).toContain("node-version-file: backend/.nvmrc");
    expect(ci).toContain("cache-dependency-path: backend/package-lock.json");
    expect(ci).toMatch(/\n {2}frontend:\n/);
    expect(ci).toContain("working-directory: frontend");
    // Los pasos de Docker usan el compose de la raíz.
    expect(ci).toMatch(/Construir las imágenes[^\n]*\n {8}working-directory: \.\n/);
  });

  it("la CI construye las imágenes en la raíz y con el secreto de relleno de la plantilla (una sola vez)", () => {
    const ci = text(tree, ".github/workflows/ci.yml");

    expect(ci).toMatch(
      /Construir las imágenes[^\n]*\n {8}working-directory: \.\n {8}env:\n(?: {10}#[^\n]*\n)? {10}JWT_ACCESS_SECRET: "build-only/,
    );
    expect(ci.match(/build-only-placeholder/g)).toHaveLength(1);
  });

  it("Dependabot mira /backend y /frontend (y las acciones de GitHub, la raíz)", () => {
    const bot = text(tree, ".github/dependabot.yml");

    expect(bot.match(/directory: .*/g)).toEqual([
      "directory: /backend",
      "directory: /",
      "directory: /backend",
      "directory: /frontend",
    ]);
    expect(bot).toMatch(/package-ecosystem: github-actions\n {4}directory: \/\n/);
  });

  it("Dependabot ignora el salto mayor de typescript también en el frontend", () => {
    const npm = text(tree, ".github/dependabot.yml")
      .split(/\n(?= {2}- package-ecosystem: )/)
      .filter((block) => block.includes("package-ecosystem: npm"));

    expect(npm).toHaveLength(2);
    for (const block of npm) {
      expect(block).toMatch(
        /ignore:[\s\S]*# [^\n]*typescript-eslint[\s\S]*- dependency-name: typescript\n {8}update-types: \["version-update:semver-major"\]/,
      );
    }
  });

  it("el compose de la raíz construye desde backend/", () => {
    const yml = text(tree, "docker-compose.yml");

    expect(yml).not.toContain("context: .\n");
    expect(yml.match(/context: \.\/backend/g)).toHaveLength(2);
  });

  it("el CORS del backend admite el origen de Vite, y la raíz documenta la regla de las cookies", () => {
    expect(text(tree, "backend/.env")).toContain("CORS_ORIGINS=http://localhost:5173");
    expect(text(tree, "backend/.env.example")).toContain("CORS_ORIGINS=http://localhost:5173");
    expect(text(tree, "frontend/.env.example")).toContain("VITE_API_URL=http://localhost:3000");
    for (const readme of ["README.md", "README.en.md"]) {
      const body = text(tree, readme);
      expect(body).toContain("SameSite=Strict");
      expect(body).toContain("Path=/auth");
    }
    expect(text(tree, "README.md")).toContain("deben compartir sitio");
    expect(text(tree, "README.en.md")).toContain("must share a site");
  });

  it("sin Docker, ni el compose de la API ni la CI de imágenes sobreviven, y el frontend sigue", () => {
    const noDocker = compose(architecture, false);

    expect(noDocker.has("backend/Dockerfile")).toBe(false);
    expect(text(noDocker, ".github/workflows/ci.yml")).not.toContain("docker compose");
    expect(text(noDocker, ".github/workflows/ci.yml")).toContain("frontend:");
    expect(text(noDocker, ".github/dependabot.yml")).not.toContain("package-ecosystem: docker");
    expect(BACKEND_FOLDER).toBe("backend");
  });
});

/** Los pasos de un workflow: el texto de cada `- name:` o `- run:`. */
const stepsOf = (yml: string): string[] => yml.split(/\n(?= {6}- )/).slice(1);

describe.each(ARCHITECTURES)("proyecto con frontend y Firebase: %s", (architecture) => {
  const backend = renderProject(
    applyVariant(readTemplate(architecture), "firebase", architecture),
    {
      name: "shop",
      architecture,
      docker: true,
      dbPort: 55440,
      cliVersion: "1.2.3",
      jwtSecret: "s".repeat(64),
    },
  );
  const frontend = renderFrontend(
    applyFrontendVariant(readFrontendTemplate("react-vite"), "firebase", "react-vite"),
    { name: "shop-web", mockup: info.mockup },
  );
  const tree = composeMonorepo(backend, frontend, {
    name: "shop",
    frontend: "react-vite",
    auth: "firebase",
    docker: true,
    proxySecret: PROXY_SECRET,
  });

  it.each([
    ["firebase", tree],
    ["jwt", compose(architecture)],
  ])("CI (%s): todo paso con docker compose se ejecuta en la raíz", (_auth, project) => {
    const docker = stepsOf(text(project, ".github/workflows/ci.yml")).filter((step) =>
      step.includes("docker compose"),
    );

    expect(docker).toHaveLength(3);
    for (const step of docker) expect(step).toMatch(/\n {8}working-directory: \.\n/);
  });

  it("el compose de la raíz no exige variables ni habla de JWT", () => {
    const yml = text(tree, "docker-compose.yml");

    expect(yml).not.toContain(":?");
    expect(yml).not.toContain("JWT_");
    expect(yml.match(/context: \.\/backend/g)).toHaveLength(2);
  });

  it("los README de la raíz explican las variables de las dos carpetas y no la cookie", () => {
    for (const readme of ["README.md", "README.en.md"]) {
      const body = text(tree, readme);
      expect(body).toContain("`backend/.env`");
      expect(body).toContain("`frontend/.env`");
      expect(body).toContain("VITE_FIREBASE_PROJECT_ID");
      expect(body.indexOf("VITE_FIREBASE_")).toBeLessThan(body.indexOf("npm run admin:create"));
      expect(body).not.toMatch(/SameSite|cookie HttpOnly|HttpOnly/);
    }
  });

  it("los README del backend usan el perfil app con --env-file", () => {
    for (const readme of ["backend/README.md", "backend/README.en.md"]) {
      expect(text(tree, readme), readme).not.toContain("docker compose --profile app");
    }
  });
});
