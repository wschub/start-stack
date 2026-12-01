/**
 * Utilidades del lock de shadcn/ui: `shadcn.lock.json` fija la versión del CLI de shadcn con la que se
 * copiaron los componentes y la huella (SHA-256) de cada archivo copiado. Lo usan `scripts/shadcn.ts`
 * (actualizar) y `tests/unit/shadcn-drift.test.ts` (detectar ediciones a mano).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");
export const LOCK_PATH = join(ROOT, "shadcn.lock.json");
/** Carpeta que es solo de shadcn: cualquier archivo que no esté en el lock es una intrusión. */
export const UI_DIR = "src/components/ui";
/** Carpeta compartida con código propio: solo se vigilan los archivos que el lock lista. */
export const HOOKS_DIR = "src/hooks";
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

/** Archivos que hoy hay en las carpetas donde shadcn copia código, ordenados. */
export function vendoredFiles(): string[] {
  return [...listFiles(UI_DIR), ...listFiles(HOOKS_DIR)].sort();
}

export function hashFile(path: string): string {
  return createHash("sha256")
    .update(readFileSync(join(ROOT, path)))
    .digest("hex");
}

/** Huellas de lo que shadcn copió: todo `src/components/ui` y, en `src/hooks`, solo lo que el lock lista. */
export function currentHashes(
  locked: readonly string[] = Object.keys(readLock().files),
): Record<string, string> {
  const wanted = new Set(locked);
  return Object.fromEntries(
    vendoredFiles()
      .filter((file) => file.startsWith(`${UI_DIR}/`) || wanted.has(file))
      .map((file) => [file, hashFile(file)]),
  );
}

/** Diferencias entre el lock y el disco: ediciones, archivos nuevos (solo en ui) y archivos que faltan. */
export function drift(lock: ShadcnLock): { changed: string[]; added: string[]; missing: string[] } {
  const now = currentHashes(Object.keys(lock.files));
  return {
    changed: Object.keys(lock.files).filter((f) => f in now && now[f] !== lock.files[f]),
    added: Object.keys(now).filter((f) => !(f in lock.files)),
    missing: Object.keys(lock.files).filter((f) => !(f in now)),
  };
}

/** Los archivos del lock, sin la carpeta entera: lo usa ESLint para ignorar solo lo copiado. */
export function lockedFiles(): string[] {
  return Object.keys(readLock().files);
}

/**
 * El registro de shadcn importa `cn` del paquete homónimo (`aliases.utils` se ignora); aquí se
 * reencamina a `@/lib/utils`. Devuelve el texto nuevo y cuántas importaciones cambió.
 */
export function rerouteCn(text: string): { text: string; count: number } {
  const pattern = 'from "cn"';
  const count = text.split(pattern).length - 1;
  return { text: text.replaceAll(pattern, 'from "@/lib/utils"'), count };
}

/** Falla con un mensaje claro si, tras copiar, ningún archivo importaba `cn` (el registro cambió). */
export function assertCnRerouted(total: number): void {
  if (total === 0) {
    throw new Error(
      'No apareció «from "cn"» en ningún archivo copiado: el registro de shadcn cambió de forma de ' +
        "importar `cn`. Revisa scripts/shadcn.ts (reencaminado a @/lib/utils) antes de actualizar el lock.",
    );
  }
}

/**
 * `sonner.tsx` (copiado de shadcn/ui) importa `next-themes`, y ese módulo lo sustituye nuestro proveedor
 * mediante un alias (vite.config.ts y tsconfig.json). Si el archivo deja de importarlo, o el alias
 * desaparece, el tema de las notificaciones dejaría de seguir al de la aplicación sin ningún error.
 */
export function themeAliasProblems(read: (path: string) => string): string[] {
  const problems: string[] = [];
  if (!/from\s+["']next-themes["']/.test(read("src/components/ui/sonner.tsx"))) {
    problems.push(
      "src/components/ui/sonner.tsx ya no importa «next-themes»: revisa el alias de src/lib/theme/next-themes.tsx.",
    );
  }
  if (!/["']next-themes["']\s*:/.test(read("vite.config.ts"))) {
    problems.push("vite.config.ts ya no define el alias «next-themes».");
  }
  if (!read("tsconfig.json").includes('"next-themes"')) {
    problems.push("tsconfig.json ya no define la ruta «next-themes».");
  }
  return problems;
}

export function readProjectFile(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}
