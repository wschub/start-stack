import { CancelError, UserError } from "./errors.ts";
import {
  isSupported,
  type ProjectOptions,
  validateChoice,
  validateProjectName,
} from "./options.ts";
import type { PatternId, ProjectType } from "./patterns/pattern.ts";
import { COMING_PATTERNS, PATTERNS } from "./patterns/registry.ts";
import {
  advisoriesFor,
  type Registry,
  patternOptions,
  resolvePatterns,
  type Target,
} from "./patterns/rules.ts";
import { type Architecture, FIXED_FEATURES, STEPS, type Step, stepById } from "./registry.ts";
import type { Prompter, Ui } from "./ui.ts";
import { readLayer } from "./variants/layer.ts";

/** Lo que el usuario indicó en la terminal. `undefined` = no lo indicó. */
export interface Flags {
  name?: string | undefined;
  choices: Partial<Record<string, string>>;
  docker?: boolean | undefined;
  git?: boolean | undefined;
  install?: boolean | undefined;
  database?: boolean | undefined;
  /** Patrones pedidos con `--pattern`. `undefined` = no se indicó ninguno. */
  patterns?: readonly string[] | undefined;
  /** Sin preguntas: lo que no se indicó toma su valor por defecto. */
  yes: boolean;
}

export interface WizardEnvironment {
  prompter: Prompter;
  ui: Ui;
  /** Solo se consulta si hace falta decidir sobre la base de datos. */
  isDockerAvailable: () => Promise<boolean>;
  /** Patrones que se ofrecen. Por defecto, los reales; las pruebas pasan algunos de mentira. */
  patterns?: Registry;
  /** ¿Tiene esta arquitectura la capa de autenticación Firebase? Por defecto, mira las capas reales. */
  hasFirebaseLayer?: (architecture: Architecture) => boolean;
}

const defaultHasFirebaseLayer = (architecture: Architecture): boolean =>
  readLayer("firebase", architecture) !== undefined;

// Temporal: la variante firebase aún no tiene frontend (el login del front usaría el SDK de Firebase).
const NO_FRONTEND_WITH_FIREBASE =
  "Frontend not available with Firebase authentication yet (JWT only); it arrives in an upcoming version";

/** Lo que una opción necesita de las elecciones anteriores. Devuelve el motivo si no se puede elegir. */
function unavailableReason(
  step: Step,
  value: string,
  chosen: Record<string, string>,
  env: WizardEnvironment,
): string | undefined {
  // Solo para lo que hoy se genera: lo demás ya es «coming soon» con cualquier autenticación.
  if (step.id === "frontend") {
    const blocked = value !== "none" && isSupported(step, value) && chosen.auth === "firebase";
    return blocked ? NO_FRONTEND_WITH_FIREBASE : undefined;
  }
  if (step.id !== "auth" || value !== "firebase") return undefined;
  const architecture = chosen.architecture as Architecture;
  const available = env.hasFirebaseLayer ?? defaultHasFirebaseLayer;
  return available(architecture)
    ? undefined
    : `Firebase authentication is not available for "${architecture}" yet`;
}

async function askChoice(
  step: Step,
  env: WizardEnvironment,
  chosen: Record<string, string>,
): Promise<string> {
  // Se dice antes de preguntar: la opción sigue a la vista, y así se sabe por qué no se puede elegir.
  if (step.id === "frontend" && chosen.auth === "firebase") {
    env.ui.info(`${NO_FRONTEND_WITH_FIREBASE}.`);
  }
  for (;;) {
    const value = await env.prompter.select({
      message: step.question,
      initial: step.default,
      options: step.choices.map((choice) => ({
        value: choice.value,
        label:
          choice.supported && unavailableReason(step, choice.value, chosen, env) === undefined
            ? choice.label
            : `${choice.label} (coming soon)`,
        ...(choice.hint === undefined ? {} : { hint: choice.hint }),
        ...(choice.description === undefined ? {} : { description: choice.description }),
      })),
    });
    const reason = unavailableReason(step, value, chosen, env);
    if (reason !== undefined) {
      env.ui.warn(`${reason}. Pick one of the other options.`);
      continue;
    }
    if (isSupported(step, value)) return value;
    env.ui.warn(
      `${step.question}: "${value}" is not supported yet (coming soon). Pick one of the other options.`,
    );
  }
}

async function decideChoice(
  step: Step,
  flags: Flags,
  env: WizardEnvironment,
  chosen: Record<string, string>,
): Promise<string> {
  const given = flags.choices[step.id] ?? flags.choices[step.flag];
  if (given !== undefined) {
    validateChoice(step, given);
    const reason = unavailableReason(step, given, chosen, env);
    if (reason !== undefined) {
      const fix = step.id === "frontend" ? ": use --auth jwt, or leave out --frontend" : "";
      throw new UserError(`${reason}${fix}.`);
    }
    return given;
  }
  return flags.yes ? step.default : askChoice(step, env, chosen);
}

async function decideBoolean(
  given: boolean | undefined,
  flags: Flags,
  env: WizardEnvironment,
  question: { message: string; initial: boolean },
): Promise<boolean> {
  if (given !== undefined) return given;
  return flags.yes ? question.initial : env.prompter.confirm(question);
}

/**
 * Valida la elección y la deja lista: añade los que otro necesita (lo dice), y muestra los avisos. Un
 * conflicto o un patrón no soportado lanza un UserError, sin escribir nada.
 */
function settlePatterns(ids: readonly string[], target: Target, env: WizardEnvironment) {
  const registry = env.patterns ?? PATTERNS;
  const { ids: resolved, added } = resolvePatterns(ids, target, registry);
  for (const id of added) {
    env.ui.info(`"${id}" was added: another pattern you chose requires it.`);
  }
  for (const advisory of advisoriesFor(resolved, target, registry)) env.ui.warn(advisory);
  return resolved as PatternId[];
}

async function decidePatterns(
  flags: Flags,
  target: Target,
  env: WizardEnvironment,
): Promise<ProjectOptions["patterns"]> {
  if (flags.patterns !== undefined) return settlePatterns(flags.patterns, target, env);
  if (flags.yes) return [];
  env.ui.info(`Coming soon: ${COMING_PATTERNS.map((pattern) => pattern.label).join(", ")}.`);
  for (;;) {
    const chosen = await env.prompter.multiselect({
      message: "Patterns (space to select, enter to continue)",
      initial: [],
      options: patternOptions(target, env.patterns ?? PATTERNS),
    });
    try {
      return settlePatterns(chosen, target, env);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      env.ui.warn(`${error.message}\nChoose the patterns again.`);
    }
  }
}

/**
 * Reúne todas las opciones del proyecto: lo que vino en la terminal se respeta y se valida; lo demás
 * se pregunta, o toma su valor por defecto con `--yes`.
 */
export async function collectOptions(
  flags: Flags,
  env: WizardEnvironment,
): Promise<ProjectOptions> {
  let name = flags.name;
  if (name === undefined) {
    if (flags.yes) throw new UserError("The project name is required: start-stack create <name>.");
    name = await env.prompter.text({
      message: "Project name",
      placeholder: "my-api",
      validate: (value) => validateProjectName(value.trim()),
    });
  }
  name = name.trim();
  const invalid = validateProjectName(name);
  if (invalid) throw new UserError(`Invalid project name "${name}". ${invalid}`);

  const chosen: Record<string, string> = {};
  for (const step of STEPS) {
    chosen[step.id] = await decideChoice(stepById(step.id), flags, env, chosen);
  }
  const target: Target = {
    architecture: chosen.architecture as Architecture,
    type: chosen.type as ProjectType,
  };
  const patterns = await decidePatterns(flags, target, env);
  if (!flags.yes) for (const feature of FIXED_FEATURES) env.ui.info(feature);

  const docker = await decideBoolean(flags.docker, flags, env, {
    message: "Include a Dockerfile and a container for the API?",
    initial: true,
  });
  const git = await decideBoolean(flags.git, flags, env, {
    message: "Initialise a git repository?",
    initial: true,
  });
  const install = await decideBoolean(flags.install, flags, env, {
    message: "Install dependencies now?",
    initial: true,
  });

  // Preparar la base de datos exige las dependencias y Docker: si falta alguna, ni se pregunta.
  let database = false;
  if (install && (await env.isDockerAvailable())) {
    database = await decideBoolean(flags.database, flags, env, {
      message: "Start the database and create the super administrator now?",
      initial: true,
    });
  } else if (flags.database === true) {
    throw new UserError(
      "--database needs the dependencies installed and Docker running (drop --no-install, start Docker).",
    );
  }

  return {
    name,
    type: chosen.type as ProjectOptions["type"],
    architecture: chosen.architecture as Architecture,
    language: chosen.language as ProjectOptions["language"],
    auth: chosen.auth as ProjectOptions["auth"],
    frontend: chosen.frontend as ProjectOptions["frontend"],
    packageManager: chosen.packageManager as ProjectOptions["packageManager"],
    docker,
    git,
    install,
    database,
    patterns,
  };
}

export { CancelError };
