import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { findFreePort } from "../../src/ports.ts";
import { type Architecture } from "../../src/registry.ts";
import { processRunner } from "../../src/runner.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";
import { runVerify } from "./verify.ts";

/**
 * `create --frontend react-vite`: backend/ + frontend/ en un solo repositorio. Hexagonal y MVC se instalan y
 * pasan el `verify` de las dos carpetas (con Postgres real en el backend); DDD y Clean comprueban la estructura
 * generada y el `doctor`, sin instalar. Con Firebase, Hexagonal completo y las demás sin instalar. Next.js, igual.
 */
const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-front-"));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function deps(cwd: string, ui: FakeUi) {
  return {
    prompter: new ScriptedPrompter([]),
    ui,
    runner: processRunner,
    cwd,
    cliVersion: "0.0.0-e2e",
    findFreePort: () => findFreePort(),
  };
}

async function doctor(project: string): Promise<void> {
  const ui = new FakeUi();
  expect(await main(["doctor"], deps(project, ui)), ui.lines.join("\n")).toBe(0);
}

describe.each(["hexagonal", "mvc"] as Architecture[])(
  "con frontend, completo: %s",
  (architecture) => {
    it("se genera, se instala y pasan el verify el backend y el frontend", async () => {
      const ui = new FakeUi();
      const name = `e2e-front-${architecture}`;

      const code = await main(
        [
          "create",
          name,
          "--yes",
          "--architecture",
          architecture,
          "--frontend",
          "react-vite",
          "--no-database",
        ],
        deps(workspace, ui),
      );
      expect(code, ui.lines.join("\n")).toBe(0);
      const project = join(workspace, name);

      await doctor(project);

      // El .env vive en backend/: los comandos de compose de la raíz no deben exigirlo para interpolar.
      const compose = await processRunner.run("docker", ["compose", "config", "--quiet"], {
        cwd: project,
      });
      expect(compose.code, compose.output).toBe(0);

      const backend = await runVerify(join(project, "backend"));
      expect(backend.code, backend.output.split("\n").slice(-40).join("\n")).toBe(0);
      expect(backend.output).toMatch(/Tests\s+\d+ passed/);
      const frontend = await runVerify(join(project, "frontend"));
      expect(frontend.code, frontend.output.split("\n").slice(-40).join("\n")).toBe(0);
      // Pruebas y compilación reales del frontend: la aplicación con login, guards, dashboard, tabla de usuarios y API simulada.
      const tests = /Tests\s+(\d+) passed/.exec(frontend.output);
      expect(Number(tests?.[1]), frontend.output.slice(-1500)).toBeGreaterThanOrEqual(100);
      expect(frontend.output).toContain("built in");
      const assets = readdirSync(join(project, "frontend/dist/assets"));
      expect(assets.filter((file) => file.endsWith(".js")).length).toBeGreaterThan(3); // carga por ruta

      // El nombre del proyecto sustituye al de la maqueta, y lo copiado de shadcn/ui sigue intacto.
      const frontendHtml = readFileSync(join(project, "frontend/index.html"), "utf8");
      expect(frontendHtml).toContain(`<title>${name}-web</title>`);
      expect(readFileSync(join(project, "frontend/src/config.ts"), "utf8")).toContain(
        `APP_NAME = "${name}-web"`,
      );
      const uiCheck = await processRunner.run("npm", ["run", "ui:check"], {
        cwd: join(project, "frontend"),
      });
      expect(uiCheck.code, uiCheck.output).toBe(0);

      // Los hooks de git quedaron en la raíz del repositorio, y nada generado se versiona.
      const hooks = await processRunner.run("git", ["config", "core.hooksPath"], { cwd: project });
      expect(hooks.output.trim()).toBe(".husky/_");
      const status = await processRunner.run("git", ["status", "--short"], { cwd: project });
      expect(status.output.trim()).toBe("");
    });

    if (architecture === "hexagonal") {
      it("add module desde la raíz trabaja en backend/ y el backend sigue pasando su verify", async () => {
        const project = join(workspace, `e2e-front-${architecture}`);
        const ui = new FakeUi();

        const code = await main(
          [
            "add",
            "module",
            "orders",
            "--field",
            "title:string",
            "--field",
            "paid:boolean",
            "--yes",
          ],
          deps(project, ui),
        );
        expect(code, ui.lines.join("\n")).toBe(0);
        expect(existsSync(join(project, "backend/src/modules/orders"))).toBe(true);
        expect(existsSync(join(project, "src"))).toBe(false);
        expect(
          JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")).apps[0].modules,
        ).toContain("orders");
        await doctor(project);
      });
    }
  },
);

describe.each(["ddd", "clean"] as Architecture[])(
  "con frontend, estructura: %s",
  (architecture) => {
    it("--dry-run lista backend/ y frontend/; generado sin instalar, el doctor no ve problemas", async () => {
      const name = `e2e-front-${architecture}`;
      const dry = new FakeUi();
      const dryCode = await main(
        [
          "create",
          name,
          "-y",
          "--architecture",
          architecture,
          "--frontend",
          "react-vite",
          "--dry-run",
        ],
        deps(workspace, dry),
      );
      expect(dryCode, dry.lines.join("\n")).toBe(0);
      expect(dry.has("backend/package.json") && dry.has("frontend/package.json")).toBe(true);

      const ui = new FakeUi();
      const code = await main(
        [
          "create",
          name,
          "-y",
          "--architecture",
          architecture,
          "--frontend",
          "react-vite",
          "--no-install",
          "--no-database",
        ],
        deps(workspace, ui),
      );
      expect(code, ui.lines.join("\n")).toBe(0);
      const project = join(workspace, name);
      for (const path of [
        ".husky/pre-commit",
        ".github/workflows/ci.yml",
        "backend/package.json",
        "frontend/package.json",
      ]) {
        expect(existsSync(join(project, path)), path).toBe(true);
      }
      await doctor(project);
    });
  },
);

describe("con frontend y Firebase", () => {
  const create = async (architecture: string, ...flags: string[]): Promise<string> => {
    const name = `e2e-front-fb-${architecture}`;
    const ui = new FakeUi();
    const code = await main(
      [
        "create",
        name,
        "--yes",
        "--architecture",
        architecture,
        "--auth",
        "firebase",
        "--frontend",
        "react-vite",
        "--no-database",
        ...flags,
      ],
      deps(workspace, ui),
    );
    expect(code, ui.lines.join("\n")).toBe(0);
    return join(workspace, name);
  };

  it("hexagonal, completo: pasan el verify las dos carpetas y no queda nada sin versionar", async () => {
    const project = await create("hexagonal");

    const backend = await runVerify(join(project, "backend"));
    expect(backend.code, backend.output.split("\n").slice(-40).join("\n")).toBe(0);
    const frontend = await runVerify(join(project, "frontend"));
    expect(frontend.code, frontend.output.split("\n").slice(-40).join("\n")).toBe(0);
    expect(existsSync(join(project, "frontend/tests/firebase/session.test.ts"))).toBe(true);
    expect(frontend.output).toMatch(/Tests\s+\d+ passed/);

    const status = await processRunner.run("git", ["status", "--short"], { cwd: project });
    expect(status.output.trim()).toBe("");
  });

  it.each(["hexagonal", "ddd", "clean", "mvc"])(
    "%s: recién creado, el doctor solo pide las variables de las dos carpetas",
    async (architecture) => {
      const project =
        architecture === "hexagonal"
          ? join(workspace, "e2e-front-fb-hexagonal")
          : await create(architecture, "--no-install");

      const ui = new FakeUi();
      expect(await main(["doctor"], deps(project, ui)), ui.lines.join("\n")).toBe(0);
      expect(ui.has("0 problem(s), 2 warning(s).")).toBe(true);
      expect(ui.has("FIREBASE_PRIVATE_KEY") && ui.has("VITE_FIREBASE_API_KEY")).toBe(true);
    },
  );
});

describe("con Next.js y Firebase", () => {
  const create = async (architecture: string, ...flags: string[]): Promise<string> => {
    const name = `e2e-next-${architecture}`;
    const ui = new FakeUi();
    const choices = ["--architecture", architecture, "--auth", "firebase", "--frontend", "next"];
    const code = await main(
      ["create", name, "--yes", ...choices, "--no-database", ...flags],
      deps(workspace, ui),
    );
    expect(code, ui.lines.join("\n")).toBe(0);
    return join(workspace, name);
  };

  it("hexagonal, completo: pasan el verify las dos carpetas y no queda nada sin versionar", async () => {
    const project = await create("hexagonal");

    const backend = await runVerify(join(project, "backend"));
    expect(backend.code, backend.output.split("\n").slice(-40).join("\n")).toBe(0);
    // Incluye la compilación y las pruebas de la web compilada.
    const frontend = await runVerify(join(project, "frontend"));
    expect(frontend.code, frontend.output.split("\n").slice(-40).join("\n")).toBe(0);
    expect(frontend.output.match(/Tests\s+\d+ passed/g)).toHaveLength(2);

    const status = await processRunner.run("git", ["status", "--short"], { cwd: project });
    expect(status.output.trim()).toBe("");
    const tracked = await processRunner.run("git", ["ls-files"], { cwd: project });
    expect(
      tracked.output
        .split("\n")
        .filter((path) => /\.env/.test(path))
        .sort(),
    ).toEqual(["backend/.env.example", "frontend/.env.example"]);
  });

  it.each(["hexagonal", "ddd", "clean", "mvc"])(
    "%s: recién creado, el doctor solo pide las variables de las dos carpetas",
    async (architecture) => {
      const project =
        architecture === "hexagonal"
          ? join(workspace, "e2e-next-hexagonal")
          : await create(architecture, "--no-install");

      const ui = new FakeUi();
      expect(await main(["doctor"], deps(project, ui)), ui.lines.join("\n")).toBe(0);
      expect(ui.has("0 problem(s), 2 warning(s).")).toBe(true);
      expect(ui.has("FIREBASE_PRIVATE_KEY") && ui.has("FIREBASE_WEB_API_KEY")).toBe(true);
    },
  );
});
