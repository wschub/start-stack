/**
 * Registro de opciones: se declara una sola vez y alimenta el asistente, las banderas, la validación
 * y los mensajes de "todavía no soportado". Una opción con `supported: false` se muestra en el
 * asistente (para que se vea el mapa del proyecto) pero no se puede elegir.
 */

export const ARCHITECTURES = ["hexagonal", "ddd", "clean", "mvc"] as const;
export type Architecture = (typeof ARCHITECTURES)[number];

export type StepId = "type" | "architecture" | "language" | "auth" | "frontend" | "packageManager";

export interface Choice {
  value: string;
  label: string;
  supported: boolean;
  hint?: string;
  /** Texto largo que el asistente muestra debajo del título de la opción. */
  description?: string;
  /** Se genera distinto según la autenticación: su etiqueta dice cuál (`React + Vite (Firebase)`). */
  dependsOnAuth?: boolean;
}

export interface Step {
  id: StepId;
  /** Nombre de la bandera de la terminal: `--architecture`. */
  flag: string;
  question: string;
  choices: readonly Choice[];
  default: string;
}

export const STEPS: readonly Step[] = [
  {
    id: "type",
    flag: "type",
    question: "Project type",
    default: "monolith",
    choices: [
      { value: "monolith", label: "Monolith", supported: true, hint: "one deployable API" },
      { value: "microservices", label: "Microservices", supported: false },
    ],
  },
  {
    id: "architecture",
    flag: "architecture",
    question: "Architecture",
    default: "hexagonal",
    choices: [
      {
        value: "hexagonal",
        label: "Hexagonal",
        supported: true,
        hint: "ports and adapters, organised by modules",
        description: [
          "The business sits in the centre; everything external (database, payments, messaging) plugs in as interchangeable pieces.",
          "+ Lightweight, easy to test, change provider without touching the business.",
          "- More interfaces than a simple layered project.",
          "Ideal for: services with many integrations, e.g. a payments service with several gateways, webhooks and idempotency; an API fed by REST, queues and cron.",
          "Monolith: yes. Microservices: the best fit, because it is lightweight.",
        ].join("\n"),
      },
      {
        value: "ddd",
        label: "Domain-Driven Design",
        supported: true,
        hint: "bounded contexts, aggregates, value objects, domain events",
        description: [
          "Code organised by business area, not by technical type, using the business's own vocabulary.",
          "+ Handles complex rules without chaos, each module evolves on its own, clear boundaries.",
          "- Steep learning curve; understand the business before coding.",
          "Ideal for: businesses with many rules and distinct areas, e.g. a full e-commerce (catalogue, orders, payments, shipping), fintech, insurance, logistics.",
          "Monolith: yes, as a modular monolith. Microservices: yes, each bounded context is a natural candidate.",
        ].join("\n"),
      },
      {
        value: "clean",
        label: "Clean Architecture",
        supported: true,
        hint: "entities, use cases, interface adapters, frameworks",
        description: [
          'Strict concentric layers; every action of the system is an explicit use case ("create order", "approve credit").',
          "+ Clear rules on where each thing goes, very maintainable long term, framework independent.",
          "- More files and boilerplate; heavy for small projects.",
          "Ideal for: medium or large applications that will live for years, e.g. a transactional dashboard, internal ERP or CRM, back office with many flows.",
          "Monolith: the best fit. Microservices: only for the big services; overkill for small ones.",
        ].join("\n"),
      },
      {
        value: "mvc",
        label: "Simple layers (MVC)",
        supported: true,
        hint: "routes, controllers, services, data access",
        description: [
          "Routes call controllers, controllers call services, services talk to the database. The classic layered layout everyone already knows.",
          "+ Fastest to start, fewest files, easy for any developer to follow.",
          "- Business rules and data access mix in the services; harder to test and change as the project grows.",
          "Ideal for: CRUD apps, MVPs, internal tools, admin panels, e.g. a product catalogue or a small booking site.",
          "Monolith: the best fit. Microservices: only for small, simple services.",
        ].join("\n"),
      },
      { value: "custom", label: "Custom", supported: false },
    ],
  },
  {
    id: "language",
    flag: "language",
    question: "Language",
    default: "node",
    choices: [
      { value: "node", label: "Node.js + TypeScript", supported: true },
      { value: "python", label: "Python", supported: false },
      { value: "java", label: "Java", supported: false },
      { value: "go", label: "Go", supported: false },
    ],
  },
  {
    id: "auth",
    flag: "auth",
    question: "Authentication",
    default: "jwt",
    choices: [
      {
        value: "jwt",
        label: "JWT with email and password",
        supported: true,
        hint: "rotating refresh tokens, password recovery, roles and permissions",
      },
      { value: "none", label: "None", supported: false },
      {
        value: "firebase",
        label: "Firebase",
        supported: true,
        hint: "Firebase Admin verifies the ID tokens; roles and permissions stay in the database",
      },
    ],
  },
  {
    id: "frontend",
    flag: "frontend",
    question: "Frontend",
    default: "none",
    choices: [
      { value: "none", label: "None (API only)", supported: true },
      {
        value: "next",
        label: "Next.js",
        supported: true,
        dependsOnAuth: true,
        hint: "backend/ + frontend/ in one repository; the session is a cookie",
      },
      {
        value: "react-vite",
        label: "React + Vite",
        supported: true,
        dependsOnAuth: true,
        hint: "backend/ + frontend/ in one repository",
      },
      { value: "angular", label: "Angular", supported: false },
    ],
  },
  {
    id: "packageManager",
    flag: "package-manager",
    question: "Package manager",
    default: "npm",
    choices: [
      { value: "npm", label: "npm", supported: true },
      { value: "pnpm", label: "pnpm", supported: false },
    ],
  },
];

export interface ArchitectureInfo {
  /** Carpeta de la maqueta de referencia de la que sale la plantilla. */
  mockup: string;
  /** Prefijo con el que la maqueta nombra su proyecto, su base de datos y su usuario. */
  prefix: string;
  /** Puerto de Postgres de la maqueta. */
  port: number;
  /** Guía para añadir la primera entidad, relativa a la raíz del proyecto. */
  guide: string;
}

export const ARCHITECTURE_INFO: Record<Architecture, ArchitectureInfo> = {
  hexagonal: {
    mockup: "hex-mockup",
    prefix: "hex",
    port: 55432,
    guide: "docs/ADDING-A-MODULE.md",
  },
  ddd: {
    mockup: "ddd-mockup",
    prefix: "ddd",
    port: 55433,
    guide: "docs/ADDING-A-CONTEXT.md",
  },
  clean: {
    mockup: "clean-mockup",
    prefix: "clean",
    port: 55434,
    guide: "docs/ADDING-A-FEATURE.md",
  },
  mvc: {
    mockup: "mvc-mockup",
    prefix: "mvc",
    port: 55435,
    guide: "docs/ADDING-A-RESOURCE.md",
  },
};

/** Lo que el proyecto generado ya incluye siempre; el asistente lo muestra y no lo pregunta. */
export const FIXED_FEATURES: readonly string[] = [
  "Testing: TDD with Vitest — unit, acceptance and integration (always included)",
  "Languages of the generated project: Spanish and English",
];

/** Nombre corto de cada autenticación, para las etiquetas que la mencionan. */
const AUTH_NAMES: Record<string, string> = { jwt: "JWT", firebase: "Firebase" };

/** La etiqueta de una opción, con la autenticación ya elegida si lo que se genera depende de ella. */
export function choiceLabel(choice: Choice, auth: string | undefined): string {
  const name = choice.dependsOnAuth && auth !== undefined ? AUTH_NAMES[auth] : undefined;
  return name === undefined ? choice.label : `${choice.label} (${name})`;
}

export function stepById(id: StepId): Step {
  const step = STEPS.find((candidate) => candidate.id === id);
  if (!step) throw new Error(`Unknown step "${id}"`);
  return step;
}
