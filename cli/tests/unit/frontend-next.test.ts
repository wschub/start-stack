import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { diagnose } from "../../src/doctor.ts";
import { FRONTEND_INFO, readFrontendTemplate, renderFrontend } from "../../src/frontend.ts";
import { ARCHITECTURES } from "../../src/registry.ts";
import { dependencies, FakeRunner, FakeUi } from "./helpers.ts";

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "start-stack-next-"));
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

const read = (path: string) => readFileSync(join(cwd, "shop", path), "utf8");
const write = (path: string, text: string) => writeFileSync(join(cwd, "shop", path), text);

async function create(...flags: string[]): Promise<FakeUi> {
  const ui = new FakeUi();
  const code = await main(
    [
      ...["create", "shop", "-y", "--no-install", "--no-database", "--no-git"],
      ...["--auth", "firebase", "--frontend", "next", ...flags],
    ],
    dependencies({ cwd, ui, runner: new FakeRunner() }),
  );
  expect(code, ui.lines.join("\n")).toBe(0);
  return ui;
}

describe("plantilla de Next.js", () => {
  const template = readFrontendTemplate("next");

  it("generar con el nombre de la maqueta la reproduce, salvo lo previsto", () => {
    const { mockup } = FRONTEND_INFO.next;
    const tree = renderFrontend(template, { name: mockup, mockup });

    const different = [...template].filter(([path, content]) => !tree.get(path)?.equals(content));
    expect(different.map(([path]) => path).sort()).toEqual([
      ".husky/pre-commit",
      ".husky/pre-push",
      "package.json",
    ]);
    expect([...tree.keys()].filter((path) => !template.has(path))).toEqual([".env"]);
  });

  it("no deja rastro del repositorio de start-stack", () => {
    const tree = renderFrontend(template, { name: "shop-web", mockup: "next-mockup" });
    const leftovers = [...tree].filter(([, content]) =>
      /next-mockup|front-mockup|shared-front|future-clock/.test(content.toString("utf8")),
    );
    expect(leftovers.map(([path]) => path)).toEqual([]);
  });

  it("ni git ni la imagen se llevan un .env", () => {
    const lines = String(template.get(".dockerignore")).split("\n");
    expect(lines).toEqual(expect.arrayContaining(["**/.env", "**/.env.*"]));
    expect(lines.filter((line) => line.startsWith("!"))).toEqual([]);
    expect(String(template.get(".gitignore")).split("\n")).toEqual(
      expect.arrayContaining([".env", ".env.*", "!.env.example"]),
    );
  });
});

describe.each(ARCHITECTURES)("create --frontend next: %s", (architecture) => {
  beforeEach(async () => {
    await create("--architecture", architecture);
  });

  it("la cookie de sesión y el secreto compartido nacen activados", () => {
    const api = parseEnv(read("backend/.env"));
    expect(api).toMatchObject({
      SESSION_COOKIE_ENABLED: "true",
      CORS_ORIGINS: "http://localhost:3001",
    });
    expect(api["PROXY_SECRET"]?.length).toBeGreaterThanOrEqual(43);
    expect(parseEnv(read("frontend/.env.local"))).toEqual({ PROXY_SECRET: api["PROXY_SECRET"] });
    // Lo que sí se versiona no lleva el secreto.
    for (const path of ["backend/.env.example", "frontend/.env.example", "frontend/.env"]) {
      expect(read(path), path).toMatch(/^PROXY_SECRET=$/m);
    }
    // Nadie adivina cuántos proxies habrá: sin configurar, no se envía ninguna IP.
    expect(parseEnv(read("frontend/.env"))["CLIENT_IP_HOPS"]).toBe("0");
  });

  it("el manifiesto, el compose, la CI, los hooks y Dependabot conocen la web", () => {
    expect(JSON.parse(read(".scaffold.json")).apps[1]).toMatchObject({
      path: "frontend",
      framework: "next",
      bundler: "turbopack",
    });
    const compose = read("docker-compose.yml");
    expect(compose).toMatch(/\n {2}web:\n {4}profiles: \["app"\]\n/);
    expect(compose).toContain("context: ./frontend");
    expect(compose).toContain("API_URL: http://api:3000");
    expect(compose).not.toContain(":?");
    expect(compose).toMatch(/\nvolumes:\n {2}pgdata:\n$/);

    const ci = read(".github/workflows/ci.yml");
    for (const step of [
      "npm run build:check",
      "npm run test:built",
      "Humo del contenedor de la web",
    ])
      expect(ci).toContain(step);
    expect(ci.split("\n  frontend:\n")[1]).not.toMatch(/npm run build\n/);

    // Al subir no se compila la web: lo hace la CI.
    expect(read(".husky/pre-commit")).toMatch(/\ncd \.\.\/frontend\nnpm run lint/);
    expect(read(".husky/pre-push")).not.toContain("frontend");
    expect(read(".husky/pre-push")).toMatch(/^cd backend\n./);

    const docker = read(".github/dependabot.yml")
      .split(/\n(?= {2}- package-ecosystem: )/)
      .filter((block) => block.includes("package-ecosystem: docker"));
    expect(docker.map((block) => /directory: (.*)/.exec(block)?.[1])).toEqual([
      "/backend",
      "/frontend",
    ]);
  });
});

describe("create --frontend next: textos", () => {
  it("los siguientes pasos nombran las variables, los puertos y CLIENT_IP_HOPS", async () => {
    const ui = await create();
    const steps = ui.lines.find((line) => line.startsWith("note:Next steps:")) ?? "";

    for (const text of [
      ...FRONTEND_INFO.next.firebaseSettings,
      "frontend/.env",
      "http://localhost:3001",
      "run both in containers",
      "CLIENT_IP_HOPS",
    ]) {
      expect(steps).toContain(text);
    }
    expect(steps).not.toContain("VITE_");
    // El secreto no se enseña.
    const secret = String(parseEnv(read("backend/.env"))["PROXY_SECRET"]);
    expect(ui.lines.join("\n")).not.toContain(secret);
  });

  it("los README de la raíz son los de Next.js, en los dos idiomas", async () => {
    await create();
    for (const readme of ["README.md", "README.en.md"]) {
      const text = read(readme);
      for (const word of ["Next.js", "3001", "FIREBASE_WEB_API_KEY", "CLIENT_IP_HOPS", "__session"])
        expect(text, readme).toContain(word);
      expect(text, readme).not.toMatch(/VITE_|Vite|5173|undefined|\$\{/);
    }
  });

  it("--no-docker quita también la imagen de la web y lo que habla de ella", async () => {
    await create("--no-docker");
    expect(() => read("frontend/Dockerfile")).toThrow("ENOENT");
    expect(() => read("frontend/.dockerignore")).toThrow("ENOENT");
    expect(read("docker-compose.yml")).not.toContain("web:");
    expect(read(".github/workflows/ci.yml")).not.toMatch(/docker|contenedor/);
    expect(read(".github/dependabot.yml")).not.toContain("ecosystem: docker");
    for (const readme of ["frontend/README.md", "frontend/README.en.md"]) {
      expect(read(readme)).not.toMatch(/docker/i);
      expect(read(readme)).toMatch(/## (Cómo funciona la sesión|How the session works)/);
    }
  });
});

describe("doctor con Next.js", () => {
  const set = (path: string, values: Record<string, string>) => {
    let text = read(path);
    for (const [name, value] of Object.entries(values)) {
      expect(text).toMatch(new RegExp(`^${name}=`, "m"));
      text = text.replace(new RegExp(`^${name}=.*$`, "m"), () => `${name}=${value}`);
    }
    write(path, text);
  };
  const warnings = () => {
    const findings = diagnose(join(cwd, "shop"));
    expect(findings.filter(({ level }) => level === "error")).toEqual([]);
    return findings.map(({ message }) => message);
  };

  beforeEach(async () => {
    await create();
  });

  const fill = () => {
    set("backend/.env", {
      FIREBASE_PROJECT_ID: "proyecto-canary",
      FIREBASE_CLIENT_EMAIL: "c@p.iam",
      FIREBASE_PRIVATE_KEY: "k",
    });
    set("frontend/.env", {
      FIREBASE_WEB_API_KEY: "clave-canary",
      FIREBASE_WEB_AUTH_DOMAIN: "p.firebaseapp.com",
      FIREBASE_WEB_PROJECT_ID: "proyecto-canary",
    });
  };

  it("recién creado solo pide las variables de Firebase de las dos carpetas", () => {
    const found = warnings();
    expect(found).toHaveLength(2);
    expect(found[0]).toContain("FIREBASE_PRIVATE_KEY");
    expect(found[1]).toContain(FRONTEND_INFO.next.firebaseSettings.join(", "));
  });

  it("con todo relleno no avisa de nada", () => {
    fill();
    expect(warnings()).toEqual([]);
  });

  it.each([
    ["backend/.env", { SESSION_COOKIE_ENABLED: "false" }, "SESSION_COOKIE_ENABLED in backend/.env"],
    ["backend/.env", { CORS_ORIGINS: "http://localhost:5173" }, "does not include the APP_ORIGIN"],
    ["backend/.env", { PORT: "3999" }, "API_URL in frontend/.env uses port 3000"],
    ["backend/.env", { PROXY_SECRET: "" }, "PROXY_SECRET is empty in backend/.env"],
    ["backend/.env", { PROXY_SECRET: "corto-canary" }, "is too short"],
    ["frontend/.env.local", { PROXY_SECRET: "" }, "PROXY_SECRET is empty in frontend/.env.local"],
    ["frontend/.env.local", { PROXY_SECRET: "x".repeat(64) }, "PROXY_SECRET is not the same"],
    ["frontend/.env", { APP_ORIGIN: "" }, "APP_ORIGIN is empty"],
    ["frontend/.env", { API_URL: "canary" }, "API_URL in frontend/.env is not an http(s) URL"],
    ["frontend/.env", { FIREBASE_WEB_API_KEY: "" }, "empty in frontend/.env: FIREBASE_WEB_API_KEY"],
    ["frontend/.env", { FIREBASE_WEB_PROJECT_ID: "otro-canary" }, "is not the same project"],
  ])("%s con %j: un aviso, sin valores", (path, values, expected) => {
    fill();
    set(path, values);

    const found = warnings();
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(expected);
    expect(found[0]).not.toContain("canary");
  });

  it("un secreto con NEXT_PUBLIC_ se avisa", () => {
    fill();
    const secret = String(parseEnv(read("backend/.env"))["PROXY_SECRET"]);
    write("frontend/.env.local", `${read("frontend/.env.local")}NEXT_PUBLIC_X=${secret}\n`);

    expect(warnings()).toEqual([expect.stringContaining("NEXT_PUBLIC_X in frontend/.env.local")]);
  });

  it("con una API desplegada no mira su configuración, que no está aquí", () => {
    fill();
    set("backend/.env", { SESSION_COOKIE_ENABLED: "false" });
    set("frontend/.env", { API_URL: "https://api.example.com" });
    expect(warnings()).toEqual([]);
  });

  it("es un error que la web ya no abra la sesión en la API", () => {
    fill();
    write("frontend/src/server/api-routes.ts", "");
    expect(diagnose(join(cwd, "shop"))).toEqual([
      { level: "error", message: expect.stringContaining("does not open the session") },
    ]);
  });
});
