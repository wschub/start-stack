import type { Rendered } from "../add/common.ts";
import type { Architecture } from "../registry.ts";

export const PATTERN_IDS = ["outbox", "cqrs"] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

/** Tipos de proyecto. Solo el monolito existe hoy; los microservicios están "coming soon". */
export const PROJECT_TYPES = ["monolith", "microservices"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export interface PatternContext {
  architecture: Architecture;
  /** Carpetas que ya hay en `prisma/migrations`, para que la nueva quede la última. */
  migrations: readonly string[];
  now: Date;
  /** Cómo se identifica a los usuarios del proyecto. Por defecto, `jwt`. */
  auth?: "jwt" | "firebase";
}

/** Algo que debe seguir existiendo en el proyecto para que el patrón funcione; lo revisa `doctor`. */
export interface PatternCheck {
  path: string;
  includes: string;
  message: string;
}

export interface Pattern {
  id: PatternId;
  label: string;
  /** Qué resuelve, en una frase. Se muestra junto a la opción en el asistente. */
  summary: string;
  /** Dónde encaja más, por arquitectura. Se muestra en el asistente. */
  fit: string;
  /** Dónde se puede usar. Lo que no encaje se rechaza (o se desactiva en el asistente). */
  supports: { architectures: readonly Architecture[]; types: readonly ProjectType[] };
  /** Patrones que deben estar también. Se añaden solos al crear; `add pattern` pide añadirlos antes. */
  requires: readonly PatternId[];
  /** Patrones con los que no puede convivir. Quien los declara lo hace valer en los dos sentidos. */
  conflicts: readonly PatternId[];
  /** Aviso por arquitectura: se muestra, pero no bloquea. */
  advisories: Partial<Record<Architecture, string>>;
  /** Archivos nuevos e inserciones sobre los marcadores de `docs/ARCHITECTURE.md`. */
  render(context: PatternContext): Rendered;
  checks(architecture: Architecture): PatternCheck[];
}

/** `20261116101530_add_outbox`, siempre posterior a las migraciones existentes. */
export function migrationName(existing: readonly string[], now: Date, name: string): string {
  const stamp = now.toISOString().replaceAll(/[-:T]/g, "").slice(0, 14);
  const last = existing
    .map((dir) => dir.slice(0, 14))
    .filter((prefix) => /^\d{14}$/.test(prefix))
    .sort()
    .at(-1);
  const next = last !== undefined && last >= stamp ? String(BigInt(last) + 1n) : stamp;
  return `${next}_${name}`;
}

/**
 * Orden de aplicación: cada patrón después de los que requiere. Un ciclo de requisitos no se sigue
 * (la validación lo rechaza antes de llegar aquí).
 */
export function orderByRequirements(
  ids: readonly string[],
  registry: Readonly<Record<string, Pattern>>,
): string[] {
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const visit = (id: string) => {
    if (ordered.includes(id) || visiting.has(id)) return;
    visiting.add(id);
    for (const required of registry[id]?.requires ?? []) visit(required);
    ordered.push(id);
  };
  for (const id of ids) visit(id);
  return ordered;
}
