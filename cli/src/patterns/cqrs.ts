import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Edit, Rendered } from "../add/common.ts";
import type { Architecture } from "../registry.ts";
import { CLI_ROOT } from "../template.ts";
import { migrationName, type Pattern, type PatternCheck, type PatternContext } from "./pattern.ts";

/** Lo que el patrón cambia en un proyecto, por arquitectura. Los archivos nuevos van en `patterns/cqrs/`. */
interface Wiring {
  /** Archivo del caso de uso que proyecta los cambios. */
  projector: string;
  /** Repositorio de usuarios de la plantilla: aquí se anota el evento dentro de la misma transacción. */
  repository: string;
  /** Línea de importación del cliente de Prisma usada por el repositorio (sin el marcador). */
  repositoryMarkers: { create: string; update: string };
  /** Cómo se escribe el evento dentro de la transacción (`tx` es el cliente de la transacción). */
  /** Al dar de alta y al guardar cambios. */
  enqueue: { create: (indent: string) => string[]; update: (indent: string) => string[] };
  /** Líneas de composición: importaciones, cableado y dónde se monta el router de lectura. */
  composition: { imports: string[]; wiring: string[]; routers: string[] };
  /** Bloque del esquema de Prisma (sin el marcador). */
  models: string[];
  /** Texto que `doctor` busca en la composición para saber que el modelo se alimenta del outbox. */
  subscription: string;
  /** Texto que `doctor` busca en el repositorio para saber que el evento va al outbox. */
  enqueued: string;
}

const USER_CHANGED_PAYLOAD = (user: string, indent: string) => [
  `${indent}  payload: {`,
  `${indent}    publicId: ${user}.publicId,`,
  `${indent}    email: ${user}.email,`,
  `${indent}    firstName: ${user}.firstName,`,
  `${indent}    lastName: ${user}.lastName,`,
  `${indent}    status: ${user}.status,`,
  `${indent}    occurredAt: ${user}.updatedAt.toISOString(),`,
  `${indent}  },`,
];

/** Sentencia que anota `user.changed` en el outbox: se ejecuta dentro de la misma transacción que el cambio. */
const enqueueUserChanged = (user: string, indent: string): string[] => [
  `${indent}await tx.outboxMessage.create({`,
  `${indent}  data: {`,
  `${indent}    publicId: randomUUID(),`,
  `${indent}    topic: "user.changed",`,
  ...USER_CHANGED_PAYLOAD(user, indent),
  `${indent}  },`,
  `${indent}});`,
];

/**
 * Al guardar cambios solo se escriben las columnas que cambian, y otra persona pudo cambiar las demás: el evento lleva la
 * fila como ha quedado, no como se leyó.
 */
const readSavedUser = (indent: string): string[] => [
  `${indent}// Como ha quedado: otra persona pudo cambiar a la vez lo que este cambio no toca.`,
  `${indent}const saved = await tx.user.findUniqueOrThrow({ where: { publicId: user.publicId } });`,
];

const USER_CHANGED = {
  create: (indent: string) => enqueueUserChanged("user", indent),
  update: (indent: string) => [...readSavedUser(indent), ...enqueueUserChanged("saved", indent)],
};

const enqueueEvents = (payload: string, indent: string): string[] => [
  `${indent}for (const event of events) {`,
  `${indent}  await tx.outboxMessage.create({`,
  `${indent}    data: {`,
  `${indent}      publicId: randomUUID(),`,
  `${indent}      topic: event.name,`,
  `${indent}      payload: JSON.parse(JSON.stringify(${payload})) as Prisma.InputJsonValue,`,
  `${indent}    },`,
  `${indent}  });`,
  `${indent}}`,
];

const MODELS = [
  "model UserSummary {",
  "  publicId        String   @id @db.Uuid",
  "  email           String",
  "  firstName       String",
  "  lastName        String",
  "  status          String",
  "  sourceUpdatedAt DateTime",
  "",
  '  @@map("user_summaries")',
  "}",
  "",
  "model ProcessedMessage {",
  "  consumer    String",
  "  messageId   String",
  "  processedAt DateTime @default(now())",
  "",
  "  @@id([consumer, messageId])",
  '  @@map("processed_messages")',
  "}",
  "",
];

/** Migración: tablas nuevas y el backfill de los usuarios que ya existen (para `add pattern` sobre proyectos vivos). */
const MIGRATION_SQL = `-- CreateTable
CREATE TABLE "user_summaries" (
    "publicId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_summaries_pkey" PRIMARY KEY ("publicId")
);

-- CreateTable
CREATE TABLE "processed_messages" (
    "consumer" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_messages_pkey" PRIMARY KEY ("consumer","messageId")
);

-- Backfill: los usuarios que ya existían entran en el modelo de lectura con su última fecha de cambio.
INSERT INTO "user_summaries" ("publicId", "email", "firstName", "lastName", "status", "sourceUpdatedAt")
SELECT "publicId", "email", "firstName", "lastName", "status"::text, "updatedAt" FROM "users"
ON CONFLICT ("publicId") DO NOTHING;
`;

const HEX: Wiring = {
  projector: "src/modules/read-models/application/use-cases/project-user-change.use-case.ts",
  repository: "src/modules/users/infrastructure/database/prisma-user.repository.ts",
  repositoryMarkers: { create: "events-create", update: "events-update" },
  enqueue: USER_CHANGED,
  composition: {
    imports: [
      `import { ListUserSummaries } from "./modules/read-models/application/use-cases/list-user-summaries.use-case.ts";`,
      `import { ProjectUserChange } from "./modules/read-models/application/use-cases/project-user-change.use-case.ts";`,
      `import { PrismaUserSummaryStore } from "./modules/read-models/infrastructure/database/prisma-user-summary-store.ts";`,
      `import { createUserSummariesRouter } from "./modules/read-models/presentation/routes/user-summaries.routes.ts";`,
    ],
    wiring: [
      `  // Modelo de lectura de usuarios (patrón cqrs): se alimenta de user.changed del outbox.`,
      `  const userSummaries = new PrismaUserSummaryStore(prisma);`,
      `  const projectUserChange = new ProjectUserChange({ store: userSummaries });`,
      `  messageBroker.subscribe("user.changed", async (message) => {`,
      `    await projectUserChange.execute(message);`,
      `  });`,
      ``,
    ],
    routers: [
      `      createUserSummariesRouter({`,
      `        listUserSummaries: new ListUserSummaries({ store: userSummaries }),`,
      `        authenticate,`,
      `        authorize,`,
      `      }),`,
    ],
  },
  models: MODELS,
  subscription: 'subscribe("user.changed"',
  enqueued: 'topic: "user.changed"',
};

const CLEAN: Wiring = {
  projector: "src/use-cases/read-models/project-user-change.use-case.ts",
  repository: "src/frameworks/database/prisma-user.repository.ts",
  repositoryMarkers: { create: "events-create", update: "events-update" },
  enqueue: USER_CHANGED,
  composition: {
    imports: [
      `import { ListUserSummaries } from "./use-cases/read-models/list-user-summaries.use-case.ts";`,
      `import { ProjectUserChange } from "./use-cases/read-models/project-user-change.use-case.ts";`,
      `import { PrismaUserSummaryStore } from "./frameworks/database/prisma-user-summary-store.ts";`,
      `import { createUserSummariesRouter } from "./frameworks/express/routes/user-summaries.routes.ts";`,
    ],
    wiring: HEX.composition.wiring,
    routers: HEX.composition.routers,
  },
  models: MODELS,
  subscription: 'subscribe("user.changed"',
  enqueued: 'topic: "user.changed"',
};

/**
 * DDD: el repositorio de identity anota en el outbox los eventos del agregado (con estado completo), dentro
 * de la misma transacción. El modelo de lectura se alimenta de user.registered, user.status_changed y user.profile_updated.
 */
const DDD: Wiring = {
  projector: "src/contexts/identity/application/event-handlers/project-user-summary.ts",
  repository: "src/contexts/identity/infrastructure/database/prisma-user.repository.ts",
  repositoryMarkers: { create: "events-create", update: "events-update" },
  enqueue: {
    create: (indent) => enqueueEvents("event", indent),
    update: (indent) => [
      ...readSavedUser(indent),
      `${indent}const { email, firstName, lastName, status } = saved;`,
      `${indent}const current = { email, firstName, lastName, status };`,
      ...enqueueEvents('"status" in event ? { ...event, ...current } : event', indent),
    ],
  },
  composition: {
    imports: [
      `import { ListUserSummaries } from "./contexts/identity/application/queries/list-user-summaries.query.ts";`,
      `import { ProjectUserSummary } from "./contexts/identity/application/event-handlers/project-user-summary.ts";`,
      `import { PrismaUserSummaryStore } from "./contexts/identity/infrastructure/database/prisma-user-summary-store.ts";`,
      `import { createUserSummariesRouter } from "./contexts/identity/presentation/routes/user-summaries.routes.ts";`,
    ],
    wiring: [
      `  // Modelo de lectura de usuarios (patrón cqrs): se alimenta de los eventos de identity que llegan al outbox.`,
      `  const userSummaries = new PrismaUserSummaryStore(prisma);`,
      `  const projectUserSummary = new ProjectUserSummary({ store: userSummaries });`,
      `  for (const topic of ["user.registered", "user.status_changed", "user.profile_updated"]) {`,
      `    messageBroker.subscribe(topic, async (message) => {`,
      `      await projectUserSummary.execute(message);`,
      `    });`,
      `  }`,
      ``,
    ],
    routers: HEX.composition.routers,
  },
  models: MODELS,
  subscription:
    'for (const topic of ["user.registered", "user.status_changed", "user.profile_updated"])',
  enqueued: "topic: event.name",
};

const WIRING: Partial<Record<Architecture, Wiring>> = { hexagonal: HEX, clean: CLEAN, ddd: DDD };

/** Archivos estáticos del patrón para una arquitectura, con sus rutas dentro del proyecto. */
function staticFiles(architecture: Architecture): Map<string, string> {
  const root = join(CLI_ROOT, "patterns", "cqrs", architecture);
  const files = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else files.set(relative(root, full).split(sep).join("/"), readFileSync(full, "utf8"));
    }
  };
  walk(root);
  return files;
}

/** Documentación del patrón, común a las arquitecturas (`patterns/cqrs/docs/`). */
function sharedDocs(): Map<string, string> {
  const root = join(CLI_ROOT, "patterns", "cqrs", "docs");
  return new Map(readdirSync(root).map((name) => [name, readFileSync(join(root, name), "utf8")]));
}

function render(context: PatternContext): Rendered {
  const wiring = WIRING[context.architecture];
  if (wiring === undefined) throw new Error(`cqrs is not available for ${context.architecture}`);
  const files = staticFiles(context.architecture);
  // La guía es común a las tres arquitecturas: se copia tal cual a docs/ del proyecto.
  for (const [name, content] of sharedDocs()) files.set(`docs/${name}`, content);
  const migration = migrationName(context.migrations, context.now, "add_user_summaries");
  files.set(`prisma/migrations/${migration}/migration.sql`, MIGRATION_SQL);

  const edits: Edit[] = [
    { path: "prisma/schema.prisma", marker: "models", lines: wiring.models },
    {
      path: wiring.repository,
      marker: "imports",
      lines: [`import { randomUUID } from "node:crypto";`],
    },
    {
      path: wiring.repository,
      marker: wiring.repositoryMarkers.create,
      lines: wiring.enqueue.create("        "),
    },
    {
      path: wiring.repository,
      marker: wiring.repositoryMarkers.update,
      lines: wiring.enqueue.update("        "),
    },
    { path: "src/composition.ts", marker: "imports", lines: wiring.composition.imports },
    { path: "src/composition.ts", marker: "wiring", lines: wiring.composition.wiring },
    { path: "src/composition.ts", marker: "read-routes", lines: wiring.composition.routers },
  ];
  return { files, edits };
}

function checks(architecture: Architecture): PatternCheck[] {
  const wiring = WIRING[architecture];
  if (wiring === undefined) return [];
  return [
    {
      path: wiring.projector,
      includes: "class ProjectUser",
      message: "the read-model projection is missing",
    },
    {
      path: "prisma/schema.prisma",
      includes: '@@map("user_summaries")',
      message: "the UserSummary model is missing from prisma/schema.prisma",
    },
    {
      path: "src/composition.ts",
      includes: wiring.subscription,
      message: "src/composition.ts does not feed the read model from the outbox",
    },
    {
      path: wiring.repository,
      includes: wiring.enqueued,
      message: "the user repository does not record its events in the outbox",
    },
    {
      path: "src/composition.ts",
      includes: "createUserSummariesRouter(",
      message: "src/composition.ts does not mount GET /users/summaries",
    },
  ];
}

export const CQRS: Pattern = {
  id: "cqrs",
  label: "CQRS (read model)",
  summary:
    "Modelo de lectura aparte, alimentado por el outbox. El CQRS ligero ya viene en hexagonal, DDD y Clean",
  fit: "Hexagonal, DDD y Clean: un modelo de lectura de usuarios se alimenta del outbox y se consulta en GET /users/summaries.",
  supports: { architectures: ["hexagonal", "ddd", "clean"], types: ["monolith"] },
  requires: ["outbox"],
  conflicts: [],
  advisories: {
    hexagonal:
      "suele ser excesivo: el CQRS ligero de la maqueta basta salvo que las lecturas necesiten otra forma de datos o escala.",
  },
  render,
  checks,
};
