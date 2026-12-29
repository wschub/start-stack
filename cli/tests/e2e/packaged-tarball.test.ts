import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { processRunner } from "../../src/runner.ts";
import { PLAIN_OUTPUT_ENV, stripAnsi } from "./ansi.ts";

/**
 * El CLI tal como llega de npm: se empaqueta desde una copia del repositorio, se borra esa copia y se instalan
 * las dos tarballs en un directorio temporal. Las demás e2e ejecutan el código del repositorio, donde está al
 * alcance todo lo que el paquete podría haberse dejado fuera.
 */
const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".."));
const sandbox = realpathSync(mkdtempSync(join(tmpdir(), "start-stack-e2e-tarball-")));
const staging = join(sandbox, "staging");
const app = join(sandbox, "app");
const projects = join(sandbox, "projects");
const installed = join(app, "node_modules", "start-stack");

afterAll(() => rmSync(sandbox, { recursive: true, force: true }));

async function run(command: string, args: string[], cwd: string) {
  const result = await processRunner.run(command, args, { cwd, env: PLAIN_OUTPUT_ENV });
  return { code: result.code, output: stripAnsi(result.output).slice(-4000) };
}

async function ok(command: string, args: string[], cwd: string): Promise<string> {
  const result = await run(command, args, cwd);
  expect(result.code, `${command} ${args.join(" ")}\n${result.output}`).toBe(0);
  return result.output;
}

/** El binario instalado, con el modelo de permisos de Node: no puede leer nada fuera del temporal. */
const confined = (bin: string, args: string[]) => [
  "--permission",
  `--allow-fs-read=${sandbox}`,
  `--allow-fs-write=${sandbox}`,
  join(app, "node_modules", bin),
  ...args,
];

const CREATE = ["--yes", "--no-git", "--no-install", "--no-database"];

function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    const path = prefix === "" ? entry : `${prefix}/${entry}`;
    return statSync(full).isDirectory() ? filesUnder(full, path) : [path];
  });
}

/** Archivos del patrón cqrs que faltan en un proyecto generado (la lista sale del repositorio). */
function missingFromCqrs(project: string, architecture: string): string[] {
  const source = join(repo, "cli", "patterns", "cqrs");
  return [
    ...filesUnder(join(source, architecture)),
    ...filesUnder(join(source, "docs")).map((name) => `docs/${name}`),
  ].filter((path) => !existsSync(join(project, path)));
}

beforeAll(async () => {
  // Copia de lo que hay en el árbol de trabajo (sin ignorados), como repositorio propio: sync-templates usa git.
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: repo, maxBuffer: 64 * 1024 * 1024 },
  ).toString("utf8");
  for (const file of listed.split("\0")) {
    if (!/^(cli|create-start-stack|[a-z]+-mockup)\//.test(file)) continue;
    if (!existsSync(join(repo, file))) continue;
    mkdirSync(dirname(join(staging, file)), { recursive: true });
    copyFileSync(join(repo, file), join(staging, file));
  }
  await ok("git", ["init", "--quiet"], staging);
  await ok("git", ["add", "--all"], staging);
  symlinkSync(join(repo, "cli", "node_modules"), join(staging, "cli", "node_modules"));

  const packs = join(sandbox, "packs");
  mkdirSync(packs);
  for (const folder of ["cli", "create-start-stack"]) {
    await ok("npm", ["pack", "--pack-destination", packs], join(staging, folder));
  }
  rmSync(staging, { recursive: true, force: true });

  mkdirSync(app);
  mkdirSync(projects);
  await ok("npm", ["init", "-y"], app);
  const tarballs = readdirSync(packs).map((name) => join(packs, name));
  await ok("npm", ["install", "--no-audit", "--no-fund", ...tarballs], app);
});

describe("CLI instalado desde las tarballs", () => {
  it("la ejecución confinada no puede leer el repositorio", async () => {
    const probe = `require("node:fs").readFileSync(${JSON.stringify(join(repo, "README.md"))})`;
    const result = await run(
      "node",
      ["--permission", `--allow-fs-read=${sandbox}`, "-e", probe],
      sandbox,
    );

    expect(result.code).not.toBe(0);
    expect(result.output).toContain("ERR_ACCESS_DENIED");
  });

  describe.each(["hexagonal", "ddd", "clean"])("%s", (architecture) => {
    it("create-start-stack genera con --pattern outbox --pattern cqrs", async () => {
      const name = `both-${architecture}`;
      const flags = ["--architecture", architecture, "--pattern", "outbox", "--pattern", "cqrs"];

      await ok(
        "node",
        confined("create-start-stack/bin.js", [name, ...flags, ...CREATE]),
        projects,
      );

      expect(missingFromCqrs(join(projects, name), architecture)).toEqual([]);
    });
  });

  it("genera con Next.js los mismos archivos que hay en la maqueta, también los de nombre raro", async () => {
    const flags = ["--auth", "firebase", "--frontend", "next", ...CREATE];
    await ok("node", confined("start-stack/dist/bin.js", ["create", "web", ...flags]), projects);

    const listed = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "next-mockup"], {
      cwd: repo,
      encoding: "utf8",
    });
    const files = listed
      .split("\n")
      .filter((path) => path !== "" && !path.includes("/.husky/") && existsSync(join(repo, path)))
      .map((path) => path.replace("next-mockup/", ""));
    expect(files).toEqual(expect.arrayContaining(["Dockerfile", ".dockerignore", ".gitignore"]));
    expect(files.some((path) => path.includes("[...path]"))).toBe(true);
    expect(files.filter((path) => !existsSync(join(projects, "web/frontend", path)))).toEqual([]);
  });

  it("add pattern cqrs sobre un proyecto con outbox, y el resultado compila", async () => {
    const project = join(projects, "added");
    await ok(
      "node",
      confined("start-stack/dist/bin.js", ["create", "added", "--pattern", "outbox", ...CREATE]),
      projects,
    );
    // add pattern ejecuta prisma format y db:generate del proyecto: necesita sus dependencias.
    await ok("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], project);

    await ok("node", [join(installed, "dist", "bin.js"), "add", "pattern", "cqrs"], project);

    expect(missingFromCqrs(project, "hexagonal")).toEqual([]);
    await ok("npm", ["run", "typecheck"], project);
  });
});
