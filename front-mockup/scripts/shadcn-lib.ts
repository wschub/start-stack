/**
 * Utilidades del lock de shadcn/ui: `shadcn.lock.json` fija la versión del CLI de shadcn con la que se
 * copiaron los componentes y la huella (SHA-256) de cada archivo copiado. Lo usan `scripts/shadcn.ts`
 * (actualizar) y `tests/unit/shadcn-drift.test.ts` (detectar ediciones a mano).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const ROOT = join(import.meta.dirname, "..");
export const LOCK_PATH = join(ROOT, "shadcn.lock.json");
/** Carpetas donde shadcn copia código (las rutas de components.json). */
export const VENDORED_DIRS = ["src/components/ui", "src/hooks"] as const;
/** Licencias permitidas para lo copiado y para los paquetes de los que depende. */
export const ALLOWED_LICENSES = ["MIT", "ISC", "Apache-2.0", "0BSD", "BSD-3-Clause"] as const;

export interface ShadcnLock {
  /** Versión exacta del CLI de shadcn (paquete npm `shadcn`). */
  shadcn: string;
  /** Licencia del código de shadcn/ui que se copia. */
  license: string;
  /** Componentes pedidos, por nombre del registro. */
  components: string[];
  /** SHA-256 de cada archivo copiado, por ruta relativa a la raíz del frontend. */
  files: Record<string, string>;
}

export function readLock(): ShadcnLock {
  return JSON.parse(readFileSync(LOCK_PATH, "utf8")) as ShadcnLock;
}

function listFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${dir}/${entry.name}`);
}

/** Los archivos que shadcn copió (todos los de las carpetas vendored), ordenados. */
export function vendoredFiles(): string[] {
  return VENDORED_DIRS.flatMap(listFiles).sort();
}

export function hashFile(path: string): string {
  return createHash("sha256")
    .update(readFileSync(join(ROOT, path)))
    .digest("hex");
}

export function currentHashes(): Record<string, string> {
  return Object.fromEntries(vendoredFiles().map((file) => [file, hashFile(file)]));
}

/** Diferencias entre el lock y el disco: ediciones, archivos nuevos y archivos que faltan. */
export function drift(lock: ShadcnLock): { changed: string[]; added: string[]; missing: string[] } {
  const now = currentHashes();
  return {
    changed: Object.keys(lock.files).filter((f) => f in now && now[f] !== lock.files[f]),
    added: Object.keys(now).filter((f) => !(f in lock.files)),
    missing: Object.keys(lock.files).filter((f) => !(f in now)),
  };
}

export function relativeToRoot(path: string): string {
  return relative(ROOT, path);
}
