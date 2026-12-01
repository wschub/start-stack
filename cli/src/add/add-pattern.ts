import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { UserError } from "../errors.ts";
import { migrationsIn } from "../patterns/tree.ts";
import { patternById } from "../patterns/registry.ts";
import { checkPatterns } from "../patterns/rules.ts";
import { type AddDeps, manifestWith, readerOf, readManifest, runStep, writePlan } from "./add.ts";
import { planChanges } from "./apply.ts";

export interface AddPatternFlags {
  id: string | undefined;
  dryRun: boolean;
  /** Aplica también la migración (necesita la base de datos arriba). */
  migrate: boolean;
}

function existingMigrations(cwd: string): string[] {
  try {
    return readdirSync(join(cwd, "prisma/migrations"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** `start-stack add pattern <id>`: aplica un patrón a un proyecto existente. */
export async function addPattern(flags: AddPatternFlags, deps: AddDeps): Promise<void> {
  const { manifest, architecture, type, dirs } = readManifest(deps.cwd);
  if (flags.id === undefined) throw new UserError("Usage: start-stack add pattern <name>.");
  const pattern = patternById(flags.id);

  const applied = Array.isArray(manifest.patterns) ? (manifest.patterns as string[]) : [];
  if (applied.includes(pattern.id)) {
    throw new UserError(`The pattern "${pattern.id}" is already in .scaffold.json.`);
  }
  // Antes de tocar nada: el conjunto completo debe ser válido para este proyecto.
  const problems = checkPatterns([...applied, pattern.id], { architecture, type });
  if (problems.length > 0) throw new UserError(problems.join("\n"));

  const rendered = pattern.render({
    architecture,
    migrations: migrationsIn(
      existingMigrations(dirs.backend).map((dir) => `prisma/migrations/${dir}/migration.sql`),
    ),
    now: new Date(),
  });
  const plan = planChanges(rendered, readerOf(dirs));
  plan.updated.set(
    ".scaffold.json",
    manifestWith(manifest, { app: false, key: "patterns" }, pattern.id),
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

  await deps.ui.task(`Adding the ${pattern.id} pattern (${architecture})`, async () => {
    await writePlan(dirs, plan);
  });

  const pending: string[] = [];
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
  // La migración ya viene escrita: solo hay que aplicarla.
  if (flags.migrate) {
    if (
      !(await runStep(deps, "Applying the migration", "npm", ["run", "db:migrate"], dirs.backend))
    ) {
      pending.push("npm run db:migrate");
    }
  } else {
    pending.push("npm run db:migrate");
  }

  const inBackend = dirs.backend === dirs.root ? [] : [`cd ${basename(dirs.backend)}`];
  deps.ui.note([...inBackend, ...pending, "npm run verify"].join("\n"), "Next steps");
  deps.ui.outro(`Added ${pattern.id}. ${pattern.fit}`);
}
