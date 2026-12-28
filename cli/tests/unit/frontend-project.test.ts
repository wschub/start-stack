import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { dependencies, FakeRunner, FakeUi } from "./helpers.ts";

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "start-stack-front-"));
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

const create = (name: string, ...flags: string[]) =>
  main(
    ["create", name, "-y", "--no-install", "--no-database", "--no-git", ...flags],
    dependencies({ cwd, ui: new FakeUi(), runner: new FakeRunner() }),
  );

describe("create --frontend react-vite", () => {
  it.each([
    ["con frontend", ["--frontend", "react-vite"], true],
    ["con frontend y sin Docker", ["--frontend", "react-vite", "--no-docker"], false],
    ["sin frontend", [], false],
  ])("los siguientes pasos %s muestran el up con --env-file: %#", async (_case, flags, shown) => {
    const ui = new FakeUi();
    const code = await main(
      ["create", "shop", "-y", "--no-install", "--no-database", "--no-git", ...flags],
      dependencies({ cwd, ui, runner: new FakeRunner() }),
    );

    expect(code, ui.lines.join("\n")).toBe(0);
    const steps = ui.lines.find((line) => line.startsWith("note:Next steps:")) ?? "";
    expect(steps.includes("docker compose --env-file backend/.env --profile app up --build")).toBe(
      shown,
    );
  });

  it("escribe backend/ y frontend/ con el manifiesto en la raíz", async () => {
    expect(await create("shop", "--frontend", "react-vite")).toBe(0);

    const project = join(cwd, "shop");
    expect(existsSync(join(project, "backend/src/composition.ts"))).toBe(true);
    expect(existsSync(join(project, "frontend/src/main.tsx"))).toBe(true);
    expect(existsSync(join(project, "src"))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8"));
    expect(manifest.apps.map((app: { path: string }) => app.path)).toEqual(["backend", "frontend"]);
    expect(JSON.parse(readFileSync(join(project, "frontend/package.json"), "utf8")).name).toBe(
      "shop-web",
    );
  });

  it('sin --frontend el proyecto sigue plano, con apps[0].path = "."', async () => {
    expect(await create("shop")).toBe(0);

    const project = join(cwd, "shop");
    expect(existsSync(join(project, "src/composition.ts"))).toBe(true);
    expect(existsSync(join(project, "backend"))).toBe(false);
    expect(JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")).apps).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")).apps[0].path).toBe(
      ".",
    );
  });

  it("--dry-run lista los archivos del monorepo y no escribe nada", async () => {
    const ui = new FakeUi();

    const code = await main(
      ["create", "shop", "-y", "--frontend", "react-vite", "--dry-run"],
      dependencies({ cwd, ui }),
    );

    expect(code).toBe(0);
    expect(ui.has("backend/package.json")).toBe(true);
    expect(ui.has("frontend/vite.config.ts")).toBe(true);
    expect(existsSync(join(cwd, "shop"))).toBe(false);
  });

  it.each(["hexagonal", "ddd", "clean", "mvc"])(
    "%s: genera la estructura completa",
    async (architecture) => {
      expect(await create("shop", "--architecture", architecture, "--frontend", "react-vite")).toBe(
        0,
      );

      const project = join(cwd, "shop");
      for (const path of [
        ".husky/pre-commit",
        ".github/workflows/ci.yml",
        "backend/docs",
        "frontend/tests/app.test.tsx",
      ]) {
        expect(existsSync(join(project, path)), path).toBe(true);
      }
    },
  );

  it.each(["hexagonal", "ddd", "clean", "mvc"])(
    "%s con --auth firebase: las dos carpetas usan Firebase y sus variables nacen vacías",
    async (architecture) => {
      expect(
        await create(
          "shop",
          "--architecture",
          architecture,
          "--auth",
          "firebase",
          "--frontend",
          "react-vite",
        ),
      ).toBe(0);

      const read = (path: string) => readFileSync(join(cwd, "shop", path), "utf8");
      expect(JSON.parse(read("backend/package.json")).dependencies["firebase-admin"]).toBeDefined();
      const web = JSON.parse(read("frontend/package.json"));
      expect(web.name).toBe("shop-web");
      expect(web.dependencies.firebase).toBeDefined();
      expect(read("frontend/src/features/auth/create-auth-provider.ts")).toContain(
        "createFirebaseAuthProvider",
      );
      expect(read("backend/.env")).toMatch(/^FIREBASE_PRIVATE_KEY=$/m);
      expect(read("backend/.env")).toContain("CORS_ORIGINS=http://localhost:5173");
      expect(read("frontend/.env")).toMatch(/^VITE_FIREBASE_API_KEY=$/m);
      expect(JSON.parse(read(".scaffold.json")).apps[0].auth.strategy).toBe("firebase");
    },
  );

  it("con jwt el frontend no lleva Firebase", async () => {
    expect(await create("shop", "--frontend", "react-vite")).toBe(0);

    expect(readFileSync(join(cwd, "shop/frontend/package.json"), "utf8")).not.toContain("firebase");
  });
});

describe("add y doctor en un proyecto con frontend", () => {
  beforeEach(async () => {
    expect(await create("shop", "--frontend", "react-vite")).toBe(0);
  });

  it("add module crea los archivos en backend/ y anota el módulo en el manifiesto de la raíz", async () => {
    const project = join(cwd, "shop");
    const runner = new FakeRunner();

    const code = await main(
      ["add", "module", "orders", "--field", "title:string", "-y"],
      dependencies({ cwd: project, runner, ui: new FakeUi() }),
    );

    expect(code).toBe(0);
    expect(
      existsSync(join(project, "backend/src/modules/orders/domain/entities/orders.entity.ts")),
    ).toBe(true);
    expect(existsSync(join(project, "src"))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8"));
    expect(manifest.apps[0].modules).toContain("orders");
    expect(manifest.apps[1].modules).toBeUndefined();
    expect(readFileSync(join(project, "backend/prisma/schema.prisma"), "utf8")).toContain(
      '@@map("orders")',
    );
    // Los comandos de Prisma corren dentro de backend/.
    expect(runner.runs.length).toBeGreaterThan(0);
    expect(runner.runs.every((entry) => entry.options.cwd === join(project, "backend"))).toBe(true);
  });

  it("add pattern aplica el patrón sobre backend/ y lo anota en la raíz", async () => {
    const project = join(cwd, "shop");
    const runner = new FakeRunner();

    const code = await main(
      ["add", "pattern", "outbox"],
      dependencies({ cwd: project, runner, ui: new FakeUi() }),
    );

    expect(code).toBe(0);
    expect(readFileSync(join(project, "backend/prisma/schema.prisma"), "utf8")).toContain(
      "OutboxMessage",
    );
    expect(JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")).patterns).toEqual([
      "outbox",
    ]);
    expect(runner.runs.every((entry) => entry.options.cwd === join(project, "backend"))).toBe(true);
  });

  it("doctor revisa backend/ y no encuentra problemas en un proyecto recién generado", async () => {
    const ui = new FakeUi();

    const code = await main(["doctor"], dependencies({ cwd: join(cwd, "shop"), ui }));

    expect(code, ui.lines.join("\n")).toBe(0);
  });

  it("doctor detecta un marcador que falta dentro de backend/", async () => {
    const project = join(cwd, "shop");
    const composition = join(project, "backend/src/composition.ts");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      composition,
      readFileSync(composition, "utf8").replace("// start-stack:routers", ""),
    );
    const ui = new FakeUi();

    const code = await main(["doctor"], dependencies({ cwd: project, ui }));

    expect(code).toBe(1);
    expect(ui.has("src/composition.ts")).toBe(true);
  });

  it("ejecutado dentro de backend/ explica que hay que correrlo desde la raíz", async () => {
    const ui = new FakeUi();

    const doctor = await main(["doctor"], dependencies({ cwd: join(cwd, "shop/backend"), ui }));
    const add = await main(
      ["add", "module", "orders"],
      dependencies({ cwd: join(cwd, "shop/backend"), ui }),
    );

    expect([doctor, add]).toEqual([1, 1]);
    expect(
      ui.lines.filter((line) => line.includes("Run") && line.includes("project root")).length,
    ).toBe(2);
  });
});
