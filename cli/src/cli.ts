import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { addModule } from "./add/add.ts";
import { addPattern } from "./add/add-pattern.ts";
import type { ProjectOptions } from "./options.ts";
import { PATTERN_IDS } from "./patterns/pattern.ts";
import { PATTERNS } from "./patterns/registry.ts";
import { applyPatternsToTree } from "./patterns/tree.ts";
import { banner } from "./banner.ts";
import { runDoctor } from "./doctor.ts";
import { CancelError, UserError } from "./errors.ts";
import {
  BACKEND_FOLDER,
  composeMonorepo,
  readFrontendTemplate,
  renderFrontend,
  FRONTEND_INFO,
} from "./frontend.ts";
import { generateSecret, renderProject, writeTree } from "./generate.ts";
import { type PostResult, runPostSteps } from "./post.ts";
import { ENVIRONMENT_CREDENTIALS } from "./variants/firebase.ts";
import { applyFrontendVariant, applyVariant } from "./variants/layer.ts";
import { ARCHITECTURE_INFO, ARCHITECTURES, STEPS } from "./registry.ts";
import { isDockerAvailable, type Runner } from "./runner.ts";
import { readTemplate, type Tree } from "./template.ts";
import { projectSummary } from "./summary.ts";
import type { Prompter, Ui } from "./ui.ts";
import { collectOptions, type Flags } from "./wizard.ts";

export interface Dependencies {
  prompter: Prompter;
  ui: Ui;
  runner: Runner;
  /** Carpeta desde la que se ejecuta el comando; el proyecto se crea dentro. */
  cwd: string;
  cliVersion: string;
  findFreePort: () => Promise<number>;
  /** Por defecto lee la plantilla de la maqueta. Las pruebas pasan una pequeña. */
  readTemplate?: typeof readTemplate;
}

/** Una línea por patrón, con lo que declara el propio patrón: así la ayuda no promete lo que luego se rechaza. */
const PATTERN_HELP = PATTERN_IDS.map((id) => {
  const { requires, supports } = PATTERNS[id];
  const missing = ARCHITECTURES.filter((a) => !supports.architectures.includes(a));
  const notes = [
    ...requires.map((required) => `requires ${required}`),
    ...(missing.length > 0 ? [`not available with ${missing.join(", ")}`] : []),
  ];
  return `${" ".repeat(43)}${id}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`;
}).join("\n");

export const HELP = `start-stack — scaffold a tested backend from a reference architecture

Usage
  start-stack create <name> [options]
  start-stack add module <name> [options]
  start-stack add pattern <name> [options]
  start-stack doctor

Options
  --architecture <hexagonal|ddd|clean|mvc>   architecture of the project (default: hexagonal)
  --auth <jwt|firebase>                  authentication (default: jwt)
  --frontend <none|react-vite|next>      add a web app next to the API (backend/ + frontend/), ready for
                                         the --auth you choose; next (Next.js) requires --auth firebase
  --type, --language, --package-manager  other choices; only the default is supported for now
  --pattern <name>                       add a pattern (repeatable):
${PATTERN_HELP}
  --no-docker                            leave out the Dockerfile and the API container
  --no-git                               do not initialise a git repository
  --no-install                           do not install dependencies
  --no-database                          do not start Postgres or create the super administrator
  -y, --yes                              no questions: show the summary and use the defaults for
                                         what is not given
  --dry-run                              list what would be created and write nothing
  -h, --help                             show this help
  -v, --version                          show the version

Options for add module
  --entity <name>                        singular name of the entity (default: the module name)
  --path <name>                          HTTP path of the module (default: the module name)
  --field <name:type>                    a field, repeatable; types: string, int, boolean, datetime
                                         (default: name:string)
  --migrate                              also create the Prisma migration (needs the database up)
  --dry-run                              list what would change and write nothing

Options for add pattern
  --migrate                              also apply the migration (needs the database up)
  --dry-run                              list what would change and write nothing

Options for doctor
  (none) checks the project: markers, manifest, wiring and migrations. Writes nothing.`;

function parseFlags(argv: readonly string[]) {
  const choiceFlags = Object.fromEntries(
    STEPS.map((step) => [step.flag, { type: "string" as const }]),
  );
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      allowNegative: true,
      options: {
        ...choiceFlags,
        docker: { type: "boolean" },
        git: { type: "boolean" },
        install: { type: "boolean" },
        database: { type: "boolean" },
        pattern: { type: "string", multiple: true },
        entity: { type: "string" },
        path: { type: "string" },
        field: { type: "string", multiple: true },
        migrate: { type: "boolean" },
        yes: { type: "boolean", short: "y" },
        "dry-run": { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (error) {
    throw new UserError(`${(error as Error).message}\n\n${HELP}`);
  }
}

function targetDirectory(cwd: string, name: string): string {
  const dir = resolve(cwd, name);
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    throw new UserError(`The directory "${name}" already exists and is not empty.`);
  }
  return dir;
}

function nextSteps(
  name: string,
  guide: string,
  result: PostResult,
  { frontend, auth, docker }: ProjectOptions,
): string {
  const lines = [`cd ${name}`];
  if (auth === "firebase") {
    const folder = frontend === "none" ? "" : `${BACKEND_FOLDER}/`;
    lines.push(
      "# First fill in FIREBASE_PROJECT_ID,",
      `# FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in ${folder}.env`,
      `# (or set ${ENVIRONMENT_CREDENTIALS}).`,
      ...(frontend === "none"
        ? []
        : [
            `# Then ${FRONTEND_INFO[frontend].firebaseSettings.slice(0, 2).join(", ")}`,
            `# and ${FRONTEND_INFO[frontend].firebaseSettings[2]} in ${FRONTEND_INFO[frontend].folder}/.env (same project).`,
          ]),
      `# See ${folder}README.en.md, “Set up Firebase”.`,
    );
  }
  if (result.manual.length > 0) lines.push(...result.manual);
  if (frontend === "none") {
    lines.push(
      "npm run dev",
      "",
      "Then open http://localhost:3000/health/ready",
      `First entity: ${guide}`,
    );
  } else {
    const web = FRONTEND_INFO[frontend];
    lines.push(
      "(cd backend && npm run dev)",
      `(cd ${web.folder} && npm run dev)   # in another terminal`,
      ...(docker
        ? [
            "",
            `Or run ${web.container ? "both in containers" : "the API in a container"} instead:`,
            "docker compose --env-file backend/.env --profile app up --build",
          ]
        : []),
      "",
      "Then open http://localhost:3000/health/ready and http://localhost:" + web.port,
      `First entity: backend/${guide}`,
      ...(web.proxySecret
        ? [
            "",
            `Before deploying, set CLIENT_IP_HOPS in ${web.folder}/.env: the exact`,
            "number of proxies in front of the web app. With 0, everyone shares",
            "the same attempt limits.",
          ]
        : []),
    );
  }
  return lines.join("\n");
}

async function create(
  positionals: readonly string[],
  values: ReturnType<typeof parseFlags>["values"],
  deps: Dependencies,
): Promise<void> {
  if (positionals.length > 1) {
    throw new UserError(
      `Unexpected argument "${positionals[1]}". Usage: start-stack create <name>.`,
    );
  }
  const yes = values.yes === true;
  const dryRun = values["dry-run"] === true;
  if (!yes) deps.ui.intro(banner(deps.cliVersion));

  const choices: Partial<Record<string, string>> = {};
  for (const step of STEPS) {
    const value = (values as Record<string, unknown>)[step.flag];
    if (typeof value === "string") choices[step.id] = value;
  }
  const flags: Flags = {
    name: positionals[0],
    choices,
    docker: values.docker,
    git: values.git,
    install: values.install,
    database: values.database,
    patterns: values.pattern,
    yes,
  };
  const options = await collectOptions(flags, {
    prompter: deps.prompter,
    ui: deps.ui,
    isDockerAvailable: () => isDockerAvailable(deps.runner, deps.cwd),
  });

  const dir = targetDirectory(deps.cwd, options.name);
  deps.ui.note(projectSummary(options), "Your project");
  // Solo en el asistente: con --yes no se pregunta nada, y --dry-run no escribe.
  if (!yes && !dryRun) {
    const proceed = await deps.prompter.confirm({
      message: "Generate this project?",
      initial: true,
    });
    if (!proceed) throw new CancelError();
  }

  const info = ARCHITECTURE_INFO[options.architecture];
  let template: Tree = (deps.readTemplate ?? readTemplate)(options.architecture);
  // La variante de autenticación va antes que los patrones: estos se insertan sobre sus archivos.
  if (options.auth === "firebase")
    template = applyVariant(template, "firebase", options.architecture);
  await applyPatternsToTree(template, options.patterns, options.architecture, new Date());
  let tree = renderProject(template, {
    name: options.name,
    architecture: options.architecture,
    docker: options.docker,
    dbPort: await deps.findFreePort(),
    cliVersion: deps.cliVersion,
    jwtSecret: generateSecret(),
  });
  if (options.frontend !== "none") {
    const front = FRONTEND_INFO[options.frontend];
    const base = readFrontendTemplate(options.frontend);
    const source =
      options.auth === front.mockupAuth || options.auth === "jwt"
        ? base
        : applyFrontendVariant(base, options.auth, options.frontend);
    const web = renderFrontend(source, {
      name: `${options.name}-web`,
      mockup: front.mockup,
    });
    tree = composeMonorepo(tree, web, {
      name: options.name,
      frontend: options.frontend,
      auth: options.auth,
      docker: options.docker,
      proxySecret: generateSecret(),
    });
  }

  if (dryRun) {
    deps.ui.info(`Dry run: ${tree.size} files would be created in ${options.name}/`);
    deps.ui.note([...tree.keys()].sort().join("\n"), "Files");
    deps.ui.outro("Nothing was written.");
    return;
  }

  await deps.ui.task(`Creating ${options.name}/ (${options.architecture})`, async () => {
    writeTree(dir, tree);
  });

  const result = await runPostSteps({
    options,
    dir,
    runner: deps.runner,
    ui: deps.ui,
    prompter: deps.prompter,
    yes,
  });

  deps.ui.note(nextSteps(options.name, info.guide, result, options), "Next steps");
  deps.ui.outro(`Done. Start with ${join(options.name, "README.md")}`);
}

/** Punto de entrada del CLI. Devuelve el código de salida del proceso. */
export async function main(argv: readonly string[], deps: Dependencies): Promise<number> {
  try {
    const { values, positionals } = parseFlags(argv);
    if (values.version) {
      deps.ui.info(deps.cliVersion);
      return 0;
    }
    if (values.help || positionals.length === 0) {
      deps.ui.info(HELP);
      return values.help || argv.length === 0 ? 0 : 1;
    }
    const [command, ...rest] = positionals;
    if (command === "create") {
      await create(rest, values, deps);
      return 0;
    }
    if (command === "add") {
      const [kind, ...args] = rest;
      if (kind === "pattern") {
        if (args.length > 1) {
          throw new UserError(
            `Unexpected argument "${args[1]}". Usage: start-stack add pattern <name>.`,
          );
        }
        await addPattern(
          { id: args[0], dryRun: values["dry-run"] === true, migrate: values.migrate === true },
          { prompter: deps.prompter, ui: deps.ui, runner: deps.runner, cwd: deps.cwd },
        );
        return 0;
      }
      if (kind !== "module") {
        throw new UserError(
          `Unknown "add" target "${kind ?? ""}". Usage: start-stack add module|pattern <name>.`,
        );
      }
      if (args.length > 1) {
        throw new UserError(
          `Unexpected argument "${args[1]}". Usage: start-stack add module <name>.`,
        );
      }
      await addModule(
        {
          name: args[0],
          entity: values.entity,
          path: values.path,
          fields: values.field ?? [],
          dryRun: values["dry-run"] === true,
          migrate: values.migrate === true,
          yes: values.yes === true,
        },
        { prompter: deps.prompter, ui: deps.ui, runner: deps.runner, cwd: deps.cwd },
      );
      return 0;
    }
    if (command === "doctor") {
      if (rest.length > 0)
        throw new UserError(`Unexpected argument "${rest[0]}". Usage: start-stack doctor.`);
      return runDoctor(deps.cwd, deps.ui);
    }
    throw new UserError(`Unknown command "${command ?? ""}".\n\n${HELP}`);
  } catch (error) {
    if (error instanceof CancelError) {
      deps.ui.warn("Cancelled. Nothing else was done.");
      return 130;
    }
    if (error instanceof UserError) {
      deps.ui.error(error.message);
      return 1;
    }
    throw error;
  }
}
