import type { Architecture } from "../registry.ts";

export interface MarkerSite {
  path: string;
  /** `imports` es `// start-stack:imports`. */
  marker: string;
}

const COMPOSITION = ["imports", "permissions", "wiring", "routers"].map((marker) => ({
  path: "src/composition.ts",
  marker,
}));
const SCHEMA = { path: "prisma/schema.prisma", marker: "models" };
const messages = (path: string): MarkerSite[] =>
  ["messages-en", "messages-es"].map((marker) => ({ path, marker }));

/** Todos los marcadores que `add module` necesita, por arquitectura. */
export const MARKERS: Record<Architecture, readonly MarkerSite[]> = {
  hexagonal: [...COMPOSITION, SCHEMA, ...messages("src/shared/i18n/messages.ts")],
  ddd: [...COMPOSITION, SCHEMA, ...messages("src/shared/i18n/messages.ts")],
  clean: [...COMPOSITION, SCHEMA, ...messages("src/interface-adapters/presenters/messages.ts")],
  mvc: [...COMPOSITION, SCHEMA, ...messages("src/lib/i18n/messages.ts")],
};

/** Dónde vive cada módulo (o contexto) y cuáles trae la base del proyecto. */
export const MODULE_LAYOUT: Record<
  Architecture,
  {
    dir: string;
    base: readonly string[];
    ignore: readonly string[];
    list: "modules" | "contexts";
    /** Si cada módulo es un archivo `<nombre><suffix>` en vez de una carpeta (MVC: services). */
    suffix?: string;
  }
> = {
  hexagonal: {
    dir: "src/modules",
    base: ["auth", "users", "settings"],
    ignore: ["health", "messaging"],
    list: "modules",
  },
  ddd: {
    dir: "src/contexts",
    base: ["identity", "settings"],
    ignore: [],
    list: "contexts",
  },
  clean: {
    dir: "src/use-cases",
    base: ["auth", "users", "settings"],
    ignore: ["health", "permissions", "ports", "messaging", "pagination"],
    list: "modules",
  },
  mvc: {
    dir: "src/services",
    base: ["auth", "users", "settings"],
    ignore: ["health", "password", "roles", "identity-sync"],
    list: "modules",
    suffix: ".service.ts",
  },
};
