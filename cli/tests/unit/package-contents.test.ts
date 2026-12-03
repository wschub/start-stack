import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Qué lleva la tarball de npm. Las pruebas leen el repositorio, donde todo está al alcance: una carpeta que el
 * código lee y que falta en `files` solo se rompe en el paquete instalado.
 */
const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Archivos de una ruta (carpeta o archivo suelto), relativos a `base` y con "/". */
function filesUnder(base: string, path: string): string[] {
  const full = join(base, path);
  if (!statSync(full).isDirectory()) return [path];
  return readdirSync(full).flatMap((entry) => filesUnder(base, `${path}/${entry}`));
}

const sources = filesUnder(cli, "src")
  .filter((path) => path.endsWith(".ts"))
  .map((path) => ({
    path,
    code: readFileSync(join(cli, path), "utf8")
      .replace(/^import\s[\s\S]*?;$/gm, "")
      .replace(/^export const CLI_ROOT\b.*$/m, ""),
  }));

// Las dos formas en que el código construye una ruta dentro del paquete.
const PACKAGE_PATH = /join\(\s*CLI_ROOT,\s*"([^"]+)"|\$\{CLI_ROOT\}\/([\w.-]+)/g;

const references = sources.flatMap(({ code }) =>
  [...code.matchAll(PACKAGE_PATH)].map((match) => match[1] ?? match[2] ?? ""),
);
// ".." sale del paquete: es la lectura de las maquetas cuando se ejecuta desde el repositorio.
const runtimePaths = [...new Set(references)].filter((path) => path !== "..").sort();

describe("rutas del paquete que lee el código", () => {
  it("solo se construyen de formas que esta prueba reconoce", () => {
    const uses = sources.flatMap(({ code }) => code.match(/\bCLI_ROOT\b/g) ?? []);

    expect(references).toHaveLength(uses.length);
    expect(runtimePaths).toEqual(expect.arrayContaining(["patterns", "templates", "variants"]));
  });

  it("parten siempre de CLI_ROOT: nadie más usa import.meta", () => {
    const others = sources.filter(
      ({ path, code }) => path !== "src/template.ts" && code.includes("import.meta"),
    );

    expect(others.map(({ path }) => path)).toEqual([]);
  });
});

describe("contenido de la tarball de start-stack", () => {
  const staging = mkdtempSync(join(tmpdir(), "start-stack-pack-"));
  let packed: string[] = [];

  beforeAll(() => {
    // Copia del paquete: así no se crean `templates/` ni `dist/` en el árbol que leen las demás pruebas.
    const skipped = new Set(["node_modules", "dist", "templates", "coverage"]);
    cpSync(cli, staging, {
      recursive: true,
      filter: (source) => dirname(source) !== cli || !skipped.has(basename(source)),
    });
    // `dist/` y `templates/` los genera prepack; para comprobar `files` basta un archivo en cada una.
    for (const stub of ["dist/bin.js", "templates/hexagonal/package.json"]) {
      mkdirSync(join(staging, dirname(stub)), { recursive: true });
      writeFileSync(join(staging, stub), "{}\n");
    }
    const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
      cwd: staging,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    // npm 11 devuelve una lista; npm 12, un objeto por nombre de paquete.
    const [entry] = Object.values(JSON.parse(output) as Record<string, unknown>) as {
      files: { path: string }[];
    }[];
    packed = (entry?.files ?? []).map((file) => file.path.split(sep).join("/")).sort();
  }, 60_000);

  afterAll(() => rmSync(staging, { recursive: true, force: true }));

  const packedUnder = (path: string) =>
    packed.filter((file) => file === path || file.startsWith(`${path}/`));
  const expected = (path: string) =>
    filesUnder(staging, relative(staging, join(staging, path))).sort();

  it.each(runtimePaths)("incluye completo lo que el código lee en %s", (path) => {
    expect(packedUnder(path)).toEqual(expected(path));
  });

  it.each(["LICENSE", "README.md", "package.json", "dist", "templates", "variants", "patterns"])(
    "incluye %s",
    (path) => {
      expect(packedUnder(path)).not.toEqual([]);
      expect(packedUnder(path)).toHaveLength(expected(path).length);
    },
  );

  it("no incluye nada fuera de esas rutas", () => {
    const allowed = /^(LICENSE|README\.md|package\.json|(dist|templates|variants|patterns)\/.+)$/;

    expect(packed.filter((file) => !allowed.test(file))).toEqual([]);
  });
});
