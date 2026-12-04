import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { UserError } from "../errors.ts";
import type { Architecture } from "../registry.ts";
import { ARCHITECTURES } from "../registry.ts";
import { PROJECT_TYPES, type ProjectType } from "../patterns/pattern.ts";
import type { Runner } from "../runner.ts";
import type { Prompter, Ui } from "../ui.ts";
import { formatPlan } from "../format.ts";
import { type Plan, planChanges } from "./apply.ts";
import type { Rendered } from "./common.ts";
import { renderClean } from "./render-clean.ts";
import { renderDdd } from "./render-ddd.ts";
import { renderHexagonal } from "./render-hexagonal.ts";
import { renderMvc } from "./render-mvc.ts";
import { buildSpec, type ModuleSpec, snake } from "./spec.ts";

export interface AddDeps {
  prompter: Prompter;
  ui: Ui;
  runner: Runner;
  cwd: string;
}

export interface AddFlags {
  name: string | undefined;
  entity: string | undefined;
  path: string | undefined;
  fields: readonly string[];
  dryRun: boolean;
  migrate: boolean;
  yes: boolean;
}

const RENDERERS: Record<Architecture, (spec: ModuleSpec) => Rendered> = {
  hexagonal: renderHexagonal,
  ddd: renderDdd,
  clean: renderClean,
  mvc: renderMvc,
};

/** Dónde anota el manifiesto lo que se añade: en DDD son contextos, en las demás, módulos. */
const MANIFEST_LIST: Record<Architecture, "modules" | "contexts"> = {
  hexagonal: "modules",
  ddd: "contexts",
  clean: "modules",
  mvc: "modules",
};

export interface Manifest {
  apps?: Record<string, unknown>[];
  patterns?: unknown;
  [key: string]: unknown;
}

/** Carpetas de un proyecto: la raíz (donde vive `.scaffold.json`) y la del backend (`apps[0].path`). */
export interface ProjectDirs {
  root: string;
  backend: string;
}

/**
 * Carpeta del backend dentro de la raíz. Sin frontend es la propia raíz (`"."`); con frontend, `backend`.
 * Un `path` que sale de la raíz no vale.
 */
export function backendDir(root: string, app: Record<string, unknown> | undefined): string {
  const path = typeof app?.["path"] === "string" && app["path"] !== "" ? app["path"] : ".";
  const full = resolve(root, path);
  if (isAbsolute(path) || (full !== resolve(root) && !full.startsWith(resolve(root) + "/"))) {
    throw new UserError(`The path "${path}" of the backend in .scaffold.json is not valid.`);
  }
  return full;
}

/** Si se ejecuta dentro de `backend/`, el manifiesto está en la carpeta de arriba: se avisa de dónde correr. */
export function missingManifestMessage(cwd: string, what: string): string {
  const parent = join(cwd, "..", ".scaffold.json");
  if (existsSync(parent)) {
    try {
      const app = (JSON.parse(readFileSync(parent, "utf8")) as Manifest).apps?.[0];
      if (app?.["path"] === basename(cwd)) {
        return `This is the ${basename(cwd)}/ folder of the project. Run ${what} from the project root (one level up), where .scaffold.json is.`;
      }
    } catch {
      // Un manifiesto ilegible se informa al ejecutarlo desde la raíz.
    }
  }
  return `There is no .scaffold.json here. Run ${what} from the root of a project created with start-stack.`;
}

export function readManifest(cwd: string): {
  manifest: Manifest;
  architecture: Architecture;
  type: ProjectType;
  dirs: ProjectDirs;
} {
  const path = join(cwd, ".scaffold.json");
  if (!existsSync(path)) {
    throw new UserError(missingManifestMessage(cwd, "this command"));
  }
  let manifest: Manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
  } catch {
    throw new UserError(".scaffold.json is not valid JSON.");
  }
  const app = manifest.apps?.[0];
  const architecture = ARCHITECTURES.find((candidate) => candidate === app?.["architecture"]);
  if (!architecture) {
    throw new UserError(
      `The architecture in .scaffold.json is not supported (expected one of: ${ARCHITECTURES.join(", ")}).`,
    );
  }
  const type = PROJECT_TYPES.find((candidate) => candidate === manifest.type);
  if (!type) {
    throw new UserError(
      `The project type "${String(manifest.type)}" in .scaffold.json is not supported (expected one of: ${PROJECT_TYPES.join(", ")}).`,
    );
  }
  return { manifest, architecture, type, dirs: { root: cwd, backend: backendDir(cwd, app) } };
}

/** El manifiesto y el compose viven en la raíz del proyecto; todo lo demás, en la carpeta del backend. */
export function pathOwner(dirs: ProjectDirs, path: string): string {
  return path === ".scaffold.json" || path === "docker-compose.yml" ? dirs.root : dirs.backend;
}

/** Lector de archivos del plan: cada ruta se busca en su carpeta. */
export function readerOf(dirs: ProjectDirs): (path: string) => string | undefined {
  return (path) => readIfExists(pathOwner(dirs, path), path);
}

export function readIfExists(cwd: string, path: string): string | undefined {
  const full = join(cwd, path);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
}

export async function runStep(
  deps: AddDeps,
  title: string,
  command: string,
  args: string[],
  cwd: string = deps.cwd,
): Promise<boolean> {
  const failure = { output: "" };
  try {
    await deps.ui.task(title, async () => {
      const result = await deps.runner.run(command, args, { cwd });
      if (result.code !== 0) {
        failure.output = result.output;
        throw new Error(`${command} exited with code ${result.code}`);
      }
    });
    return true;
  } catch {
    const detail = failure.output.trim().split("\n").slice(-15).join("\n");
    deps.ui.error(`${title} failed.${detail ? `\n${detail}` : ""}`);
    return false;
  }
}

/** Da formato al plan con la configuración del proyecto y lo escribe en disco. */
export async function writePlan(dirs: ProjectDirs, plan: Plan): Promise<Plan> {
  const formatted = await formatPlan(plan, () => readIfExists(dirs.backend, ".prettierrc.json"));
  for (const [path, content] of [...formatted.created, ...formatted.updated]) {
    const full = join(pathOwner(dirs, path), path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return formatted;
}

/** Texto del manifiesto con `value` añadido a la lista `key` de la app (o del proyecto, si `app` es false). */
export function manifestWith(
  manifest: Manifest,
  where: { app: true; key: string } | { app: false; key: string },
  value: string,
): string {
  const copy = structuredClone(manifest);
  const target: Record<string, unknown> | undefined = where.app ? copy.apps?.[0] : copy;
  if (target) {
    const current = Array.isArray(target[where.key]) ? (target[where.key] as string[]) : [];
    target[where.key] = [...current, value];
  }
  return `${JSON.stringify(copy, null, 2)}\n`;
}

/** `start-stack add module <nombre>`: crea un módulo (o contexto, o funcionalidad) completo y lo conecta. */
export async function addModule(flags: AddFlags, deps: AddDeps): Promise<void> {
  const { manifest, architecture, dirs } = readManifest(deps.cwd);

  let name = flags.name;
  if (name === undefined) {
    if (flags.yes) throw new UserError("Usage: start-stack add module <name>.");
    name = await deps.prompter.text({
      message: "Module name (lowercase, hyphens allowed)",
      placeholder: "products",
    });
  }
  const spec = buildSpec({
    module: name,
    entity: flags.entity,
    path: flags.path,
    fields: flags.fields,
  });
  const rendered = RENDERERS[architecture](spec);
  const plan = planChanges(rendered, readerOf(dirs));

  const listName = MANIFEST_LIST[architecture];
  plan.updated.set(
    ".scaffold.json",
    manifestWith(manifest, { app: true, key: listName }, spec.module),
  );

  if (flags.dryRun) {
    deps.ui.info(
      `Dry run: ${plan.created.size} files would be created and ${plan.updated.size} updated.`,
    );
    deps.ui.note(
      [
        ...[...plan.created.keys()].sort().map((path) => `+ ${path}`),
        ...[...plan.updated.keys()].sort().map((path) => `~ ${path}`),
      ].join("\n"),
      "Files",
    );
    deps.ui.outro("Nothing was written.");
    return;
  }

  await deps.ui.task(`Adding ${spec.module} (${architecture})`, async () => {
    await writePlan(dirs, plan);
  });

  const pending: string[] = [];
  const migration = `add_${snake(spec.module)}`;
  if (
    !(await runStep(
      deps,
      "Formatting the Prisma schema",
      "npx",
      ["prisma", "format"],
      dirs.backend,
    ))
  ) {
    pending.push("npx prisma format");
  }
  if (flags.migrate) {
    if (
      !(await runStep(
        deps,
        "Creating the migration",
        "npx",
        ["prisma", "migrate", "dev", "--name", migration],
        dirs.backend,
      ))
    ) {
      pending.push(`npx prisma migrate dev --name ${migration}`);
    }
  } else {
    pending.push(`npx prisma migrate dev --name ${migration}`);
  }
  if (
    !(await runStep(
      deps,
      "Generating the Prisma client",
      "npm",
      ["run", "db:generate"],
      dirs.backend,
    ))
  ) {
    pending.push("npm run db:generate");
  }

  const inBackend = dirs.backend === dirs.root ? [] : [`cd ${basename(dirs.backend)}`];
  deps.ui.note(
    [
      ...inBackend,
      ...pending,
      "npm run verify",
      "",
      `Permissions "${spec.module}:read" and "${spec.module}:manage" now exist: assign them to a role.`,
    ].join("\n"),
    "Next steps",
  );
  deps.ui.outro(`Added ${spec.module}. Review the generated code, then commit it.`);
}
