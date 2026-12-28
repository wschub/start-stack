import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARCHITECTURES, ARCHITECTURE_INFO } from "../../src/registry.ts";

interface Locked {
  version: string;
  dependencies?: Record<string, string>;
}

type Lock = Record<string, Locked>;

const REPOSITORY = new URL("../../../", import.meta.url);

const lockfiles = ARCHITECTURES.flatMap((architecture) => [
  `${ARCHITECTURE_INFO[architecture].mockup}/package-lock.json`,
  `cli/variants/firebase/${architecture}/files/package-lock.json`,
]);

interface Manifest {
  overrides?: Record<string, string | Record<string, string>>;
}

const read = (path: string): Lock =>
  (JSON.parse(readFileSync(new URL(path, REPOSITORY), "utf8")) as { packages: Lock }).packages;

const parts = (version: string) => version.split(".").map(Number) as [number, number, number];

/** GHSA-g3hv-75wg-m249 y GHSA-c859-jr93-m5j4: afectan a minimatch desde la 7 y se corrigen en la 11.0.8. */
function vulnerable(version: string): boolean {
  const [major, minor, patch] = parts(version);
  if (major < 7) return false;
  return major < 11 || (major === 11 && minor === 0 && patch < 8);
}

/** GHSA-f763-mv98-7rv9: `mysql2` se corrige en la 3.25.0. Lo pide `prisma`, con la versión exacta. */
function mysql2Fixed(version: string): boolean {
  const [major, minor] = parts(version.replace(/^[\^~]/, ""));
  return major > 3 || (major === 3 && minor >= 25);
}

/** La copia que Node resolvería desde `from`: la más cercana subiendo por node_modules. */
function resolved(lock: Lock, from: string, name: string): Locked | undefined {
  let base = from;
  for (;;) {
    const found = lock[`${base === "" ? "" : `${base}/`}node_modules/${name}`];
    if (found || base === "") return found;
    const cut = base.lastIndexOf("/node_modules/");
    base = cut === -1 ? "" : base.slice(0, cut);
  }
}

describe.each(lockfiles)("dependencias bloqueadas en %s", (path) => {
  const lock = read(path);
  const named = (name: string) =>
    Object.entries(lock).filter(([key]) => key.endsWith(`node_modules/${name}`));

  it("no trae ningún minimatch con avisos de seguridad abiertos", () => {
    const found = named("minimatch").map(([, entry]) => entry.version);

    expect(found.length).toBeGreaterThan(0);
    expect(found.filter(vulnerable)).toEqual([]);
  });

  // Un override que fuerce solo minimatch deja a glob 10 con un minimatch que no es el suyo: no falla,
  // simplemente deja de encontrar archivos. Cada glob debe recibir la versión mayor que declara.
  it("cada glob usa la versión mayor de minimatch que declara", () => {
    const mismatched = named("glob").flatMap(([key, glob]) => {
      const declared = /\d+/.exec(glob.dependencies?.minimatch ?? "")?.[0];
      const installed = resolved(lock, key, "minimatch")?.version.split(".")[0];
      return declared === installed ? [] : [`${key}@${glob.version}: ${declared} ≠ ${installed}`];
    });

    expect(mismatched).toEqual([]);
  });

  it("no instala ningún mysql2 con el aviso de seguridad", () => {
    const found = named("mysql2").map(([, entry]) => entry.version);

    expect(found.filter((version) => !mysql2Fixed(version))).toEqual([]);
  });

  // El override sobra en cuanto Prisma pida una versión corregida: esta prueba falla entonces para que se retire.
  it("lleva el override de mysql2 solo mientras Prisma pida una versión vulnerable", () => {
    const manifest = JSON.parse(
      readFileSync(new URL(path.replace("package-lock.json", "package.json"), REPOSITORY), "utf8"),
    ) as Manifest;
    const requested = lock["node_modules/prisma"]?.dependencies?.mysql2;
    const needed = requested !== undefined && !mysql2Fixed(requested);

    expect(
      manifest.overrides?.prisma,
      needed
        ? `prisma pide mysql2 ${requested}: hace falta el override`
        : "prisma ya no pide un mysql2 vulnerable: retira el override (docs/es/mantenimiento.md)",
    ).toEqual(needed ? { mysql2: "^3.25.0" } : undefined);
  });
});
