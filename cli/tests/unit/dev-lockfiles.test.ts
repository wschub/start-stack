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

const read = (path: string): Lock =>
  (JSON.parse(readFileSync(new URL(path, REPOSITORY), "utf8")) as { packages: Lock }).packages;

const parts = (version: string) => version.split(".").map(Number) as [number, number, number];

/** GHSA-g3hv-75wg-m249 y GHSA-c859-jr93-m5j4: afectan a minimatch desde la 7 y se corrigen en la 11.0.8. */
function vulnerable(version: string): boolean {
  const [major, minor, patch] = parts(version);
  if (major < 7) return false;
  return major < 11 || (major === 11 && minor === 0 && patch < 8);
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
});
