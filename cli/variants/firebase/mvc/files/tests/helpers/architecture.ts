import { posix } from "node:path";

/**
 * Reglas de dependencia de la arquitectura MVC por capas (ver docs/ARCHITECTURE.md):
 *
 *   routes → controllers → services → data → (Prisma)
 *   routes → middlewares → services
 *   controllers, middlewares → lib        services → lib        data → lib
 *
 * Es una función pura: recibe "ruta → contenido" y devuelve las violaciones. No toca el disco.
 */

export type Layer =
  | "routes"
  | "controllers"
  | "middlewares"
  | "services"
  | "data"
  | "lib"
  | "schemas"
  | "permissions"
  | "config"
  | "generated"
  | "root";

export interface Violation {
  file: string;
  imported: string;
  rule: string;
}

/** Qué capas puede importar cada capa. "root" (main, app, composition, cli) puede importar todo. */
const ALLOWED: Record<Layer, readonly Layer[]> = {
  routes: ["controllers", "middlewares", "lib", "permissions"],
  controllers: ["services", "schemas", "lib", "permissions"],
  middlewares: ["services", "lib", "permissions"],
  services: ["services", "data", "lib", "permissions"],
  data: ["data", "lib", "generated"],
  generated: [],
  lib: ["lib"],
  schemas: ["lib"],
  permissions: ["lib"],
  config: ["config", "lib"],
  root: [
    "routes",
    "controllers",
    "middlewares",
    "services",
    "data",
    "lib",
    "schemas",
    "permissions",
    "config",
    "generated",
    "root",
  ],
};

const isFirebase = (specifier: string): boolean => specifier.startsWith("firebase-admin");

/**
 * Paquetes de terceros prohibidos por capa (Prisma solo en data y en la composición; `firebase-admin` solo
 * en lib/identity).
 */
const FORBIDDEN_PACKAGES: Partial<Record<Layer, (specifier: string) => boolean>> = {
  services: (s) =>
    s.startsWith("@prisma/") || s.includes("generated/") || s === "express" || isFirebase(s),
  controllers: (s) => s.startsWith("@prisma/") || s.includes("generated/") || isFirebase(s),
  routes: (s) => s.startsWith("@prisma/") || s.includes("generated/") || isFirebase(s),
  middlewares: (s) => s.startsWith("@prisma/") || s.includes("generated/") || isFirebase(s),
  data: isFirebase,
  lib: (s) => s.startsWith("@prisma/") || s.includes("generated/"),
  schemas: (s) => s.startsWith("@prisma/") || s.includes("generated/") || isFirebase(s),
  permissions: (s) => s.startsWith("@prisma/") || s.includes("generated/") || isFirebase(s),
};

const IMPORT = /(?:from\s*|import\s*\(\s*|import\s*)(["'])([^"'\n]+)\1/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

export function importsOf(source: string): string[] {
  return [...stripComments(source).matchAll(IMPORT)].map((match) => match[2] ?? "");
}

/** Capa de un archivo de src/ (ruta relativa a src/), o undefined si no es de src. */
export function layerOf(path: string): Layer | undefined {
  const [first] = path.split("/");
  if (path.includes("/") === false) return "root";
  switch (first) {
    case "routes":
    case "controllers":
    case "middlewares":
    case "services":
    case "data":
    case "lib":
    case "schemas":
    case "permissions":
    case "config":
    case "generated":
      return first;
    case "cli":
      return "root";
    default:
      return undefined;
  }
}

/** Ruta relativa a src/ de un import, o undefined si no apunta a src/. */
function targetOf(file: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  return posix.normalize(posix.join(posix.dirname(file), specifier));
}

/** Devuelve las violaciones de las reglas de capas, de la forma de los imports y de los ciclos. */
export function checkLayers(files: Readonly<Record<string, string>>): Violation[] {
  const violations: Violation[] = [];
  const services = new Map<string, Set<string>>();

  for (const [file, source] of Object.entries(files)) {
    const from = layerOf(file);
    if (from === undefined) continue;
    for (const specifier of importsOf(source)) {
      const forbiddenPackage = FORBIDDEN_PACKAGES[from];
      if (!specifier.startsWith(".") && forbiddenPackage?.(specifier)) {
        violations.push({ file, imported: specifier, rule: `packages:${from}` });
        continue;
      }
      const target = targetOf(file, specifier);
      if (target === undefined) continue;
      const to = layerOf(target);
      if (to === undefined) {
        violations.push({ file, imported: specifier, rule: "outside-src" });
        continue;
      }
      if (!ALLOWED[from].includes(to)) {
        violations.push({ file, imported: specifier, rule: `${from}->${to}` });
      }
      if (from === "services" && to === "services") {
        const set = services.get(file) ?? new Set<string>();
        set.add(target);
        services.set(file, set);
      }
    }
  }

  for (const cycle of cyclesOf(services)) {
    violations.push({ file: cycle[0] ?? "", imported: cycle.join(" → "), rule: "services-cycle" });
  }
  return violations;
}

/** Ciclos entre servicios (un servicio no puede depender, directa o indirectamente, de sí mismo). */
export function cyclesOf(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const cycles: string[][] = [];
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (node: string) => {
    if (state.get(node) === "done") return;
    if (state.get(node) === "visiting") {
      cycles.push([...stack.slice(stack.indexOf(node)), node]);
      return;
    }
    state.set(node, "visiting");
    stack.push(node);
    for (const next of graph.get(node) ?? []) visit(next);
    stack.pop();
    state.set(node, "done");
  };
  for (const node of graph.keys()) visit(node);
  return cycles;
}
