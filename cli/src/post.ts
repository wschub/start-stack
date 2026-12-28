import { join } from "node:path";
import { BACKEND_FOLDER, FRONTEND_INFO } from "./frontend.ts";
import type { ProjectOptions } from "./options.ts";
import type { Runner } from "./runner.ts";
import type { Prompter, Ui } from "./ui.ts";

export interface PostContext {
  options: ProjectOptions;
  /** Carpeta del proyecto recién generado. */
  dir: string;
  runner: Runner;
  ui: Ui;
  prompter: Prompter;
  /** Sin preguntas: no se puede pedir el superadministrador. */
  yes: boolean;
}

export interface PostResult {
  /** Comandos que el usuario debe ejecutar él mismo porque un paso se saltó o falló. */
  manual: string[];
  gitInitialised: boolean;
  installed: boolean;
  databaseReady: boolean;
  adminCreated: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ADMIN_PASSWORD_MIN = 12;
export const ADMIN_PASSWORD_MAX = 128;

/** Un paso externo con indicador. Devuelve false (y muestra la salida) si el comando falla. */
async function step(
  ctx: PostContext,
  title: string,
  command: string,
  args: string[],
  env?: Record<string, string>,
  cwd: string = ctx.dir,
): Promise<boolean> {
  const failure = { output: "" };
  try {
    await ctx.ui.task(title, async () => {
      const result = await ctx.runner.run(command, args, {
        cwd,
        ...(env ? { env } : {}),
      });
      if (result.code !== 0) {
        failure.output = result.output;
        throw new Error(`${command} exited with code ${result.code}`);
      }
    });
    return true;
  } catch {
    const detail = failure.output.trim().split("\n").slice(-15).join("\n");
    ctx.ui.error(`${title} failed.${detail ? `\n${detail}` : ""}`);
    return false;
  }
}

async function initGit(ctx: PostContext): Promise<boolean> {
  if (!(await step(ctx, "Initialising git", "git", ["init", "-b", "main"]))) return false;
  if (!(await step(ctx, "Staging files", "git", ["add", "-A"]))) return false;
  // Antes de instalar: los hooks de git aún no existen y el primer commit no ejecuta las pruebas.
  return step(ctx, "Creating the first commit", "git", [
    "commit",
    "-m",
    "chore: initial commit from start-stack",
  ]);
}

/** Carpeta del backend: la raíz si el proyecto es plano, `backend/` si lleva frontend. */
function backendOf(ctx: PostContext): string {
  return ctx.options.frontend === "none" ? ctx.dir : join(ctx.dir, BACKEND_FOLDER);
}

/** Cómo se escribe un comando para el usuario: con frontend, dentro de su carpeta. */
function inFolder(ctx: PostContext, folder: string, command: string): string {
  return ctx.options.frontend === "none" ? command : `(cd ${folder} && ${command})`;
}

async function createAdmin(ctx: PostContext): Promise<boolean> {
  const { prompter } = ctx;
  const email = await prompter.text({
    message: "Super administrator email",
    placeholder: "admin@example.com",
    validate: (value) => (EMAIL.test(value.trim()) ? undefined : "Enter a valid email."),
  });
  const firstName = await prompter.text({
    message: "First name",
    validate: (value) => (value.trim() === "" ? "Required." : undefined),
  });
  const lastName = await prompter.text({
    message: "Last name",
    validate: (value) => (value.trim() === "" ? "Required." : undefined),
  });
  const password = await prompter.password({
    message: `Password (${ADMIN_PASSWORD_MIN}-${ADMIN_PASSWORD_MAX} characters)`,
    validate: (value) =>
      value.length >= ADMIN_PASSWORD_MIN && value.length <= ADMIN_PASSWORD_MAX
        ? undefined
        : `Use between ${ADMIN_PASSWORD_MIN} and ${ADMIN_PASSWORD_MAX} characters.`,
  });

  // La contraseña viaja en una variable de entorno, nunca como argumento: los argumentos quedan
  // en la lista de procesos.
  return step(
    ctx,
    "Creating the super administrator",
    "npm",
    [
      "run",
      "admin:create",
      "--",
      "--email",
      email.trim(),
      "--first-name",
      firstName.trim(),
      "--last-name",
      lastName.trim(),
    ],
    { ADMIN_PASSWORD: password },
    backendOf(ctx),
  );
}

/** Git, dependencias, base de datos y superadministrador. Un paso que falla no impide los demás. */
export async function runPostSteps(ctx: PostContext): Promise<PostResult> {
  const { options } = ctx;
  const result: PostResult = {
    manual: [],
    gitInitialised: false,
    installed: false,
    databaseReady: false,
    adminCreated: false,
  };

  if (options.git) {
    result.gitInitialised = await initGit(ctx);
    if (!result.gitInitialised) result.manual.push("git init -b main && git add -A && git commit");
  }

  const back = backendOf(ctx);
  // Con frontend, el compose está en la raíz y el .env en backend/: compose solo lee el de la raíz.
  const composeEnv = options.frontend === "none" ? [] : ["--env-file", `${BACKEND_FOLDER}/.env`];
  const upPostgres = ["docker", "compose", ...composeEnv, "up", "-d", "--wait", "postgres"].join(
    " ",
  );
  const manualInstall = [
    inFolder(ctx, BACKEND_FOLDER, "npm ci"),
    inFolder(ctx, BACKEND_FOLDER, "npm run db:generate"),
    ...(options.frontend === "none"
      ? []
      : [inFolder(ctx, FRONTEND_INFO[options.frontend].folder, "npm ci")]),
  ];
  if (options.install) {
    result.installed =
      (await step(ctx, "Installing dependencies", "npm", ["ci"], undefined, back)) &&
      (await step(
        ctx,
        "Generating the Prisma client",
        "npm",
        ["run", "db:generate"],
        undefined,
        back,
      )) &&
      (options.frontend === "none" ||
        (await step(
          ctx,
          "Installing the frontend dependencies",
          "npm",
          ["ci"],
          undefined,
          join(ctx.dir, FRONTEND_INFO[options.frontend].folder),
        )));
    if (!result.installed) result.manual.push(...manualInstall);
  } else {
    result.manual.push(...manualInstall);
  }

  if (options.database && result.installed) {
    result.databaseReady =
      (await step(ctx, "Starting Postgres", "docker", [
        "compose",
        ...composeEnv,
        "up",
        "-d",
        "--wait",
        "postgres",
      ])) &&
      (await step(ctx, "Applying the migrations", "npm", ["run", "db:migrate"], undefined, back));

    if (!result.databaseReady) {
      result.manual.push(upPostgres, inFolder(ctx, BACKEND_FOLDER, "npm run db:migrate"));
    } else if (options.auth === "firebase") {
      // Crear la cuenta exige las credenciales de Firebase, que solo tiene quien despliega.
      ctx.ui.info(
        `Fill in FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in ${options.frontend === "none" ? "" : `${BACKEND_FOLDER}/`}.env (or set FIREBASE_USE_DEFAULT_CREDENTIALS=true), then create the super administrator.`,
      );
      result.manual.push(inFolder(ctx, BACKEND_FOLDER, "npm run admin:create"));
    } else if (ctx.yes) {
      result.manual.push(inFolder(ctx, BACKEND_FOLDER, "npm run admin:create"));
    } else {
      result.adminCreated = await createAdmin(ctx);
      if (!result.adminCreated)
        result.manual.push(inFolder(ctx, BACKEND_FOLDER, "npm run admin:create"));
    }
  } else {
    result.manual.push(upPostgres, inFolder(ctx, BACKEND_FOLDER, "npm run db:migrate"));
    result.manual.push(inFolder(ctx, BACKEND_FOLDER, "npm run admin:create"));
  }

  return result;
}
