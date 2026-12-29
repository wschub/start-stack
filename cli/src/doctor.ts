import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { backendDir, missingManifestMessage } from "./add/add.ts";
import { countMarker } from "./add/apply.ts";
import { connectionWarnings, proxySecretWarnings, serverConnectionWarnings } from "./connection.ts";
import { type Frontend, FRONTEND_INFO } from "./frontend.ts";
import { MARKERS, MODULE_LAYOUT } from "./add/markers.ts";
import { namesOf, buildSpec } from "./add/spec.ts";
import { PROJECT_TYPES } from "./patterns/pattern.ts";
import { PATTERNS } from "./patterns/registry.ts";
import { checkPatterns } from "./patterns/rules.ts";
import { ARCHITECTURES, type Architecture } from "./registry.ts";
import type { Ui } from "./ui.ts";
import {
  credentialsWarning,
  firebaseChecks,
  FRONTEND_CHECKS,
  webSettingsWarning,
} from "./variants/firebase.ts";

export interface Finding {
  level: "error" | "warning";
  message: string;
}

interface Manifest {
  apps?: Record<string, unknown>[];
  [key: string]: unknown;
}

const read = (cwd: string, path: string): string | undefined => {
  const full = join(cwd, path);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
};

const subdirectories = (cwd: string, path: string): string[] => {
  const full = join(cwd, path);
  if (!existsSync(full)) return [];
  return readdirSync(full).filter((entry) => statSync(join(full, entry)).isDirectory());
};

/** Módulos en disco: carpetas, o archivos `<nombre><suffix>` cuando la arquitectura los usa así. */
function modulesOnDisk(cwd: string, layout: { dir: string; suffix?: string }): string[] {
  if (layout.suffix === undefined) return subdirectories(cwd, layout.dir);
  const full = join(cwd, layout.dir);
  if (!existsSync(full)) return [];
  return readdirSync(full)
    .filter((file) => file.endsWith(layout.suffix ?? ""))
    .map((file) => file.slice(0, -(layout.suffix ?? "").length));
}

/** Comprueba que el proyecto sigue siendo uno donde `add module` puede trabajar. No escribe nada. */
export function diagnose(cwd: string): Finding[] {
  const manifestText = read(cwd, ".scaffold.json");
  if (manifestText === undefined) {
    return [
      {
        level: "error",
        message: missingManifestMessage(cwd, "doctor"),
      },
    ];
  }
  let manifest: Manifest;
  try {
    manifest = JSON.parse(manifestText) as Manifest;
  } catch {
    return [{ level: "error", message: ".scaffold.json is not valid JSON." }];
  }
  const app = manifest.apps?.[0];
  const architecture: Architecture | undefined = ARCHITECTURES.find(
    (candidate) => candidate === app?.["architecture"],
  );
  if (!app || !architecture) {
    return [
      {
        level: "error",
        message: `The architecture in .scaffold.json is not supported (expected one of: ${ARCHITECTURES.join(", ")}).`,
      },
    ];
  }

  const type = PROJECT_TYPES.find((candidate) => candidate === manifest["type"]);
  if (!type) {
    return [
      {
        level: "error",
        message: `The project type "${String(manifest["type"])}" in .scaffold.json is not supported (expected one of: ${PROJECT_TYPES.join(", ")}).`,
      },
    ];
  }

  // Con frontend, el backend vive en `apps[0].path` (p. ej. backend/); el manifiesto sigue en la raíz.
  let dir: string;
  try {
    dir = backendDir(cwd, app);
  } catch (failure) {
    return [{ level: "error", message: (failure as Error).message }];
  }

  const findings: Finding[] = [];
  const error = (message: string) => findings.push({ level: "error", message });
  const warning = (message: string) => findings.push({ level: "warning", message });

  // 1. Marcadores
  for (const { path, marker } of MARKERS[architecture]) {
    const content = read(dir, path);
    if (content === undefined) {
      error(`${path} does not exist (it holds the marker "// start-stack:${marker}").`);
      continue;
    }
    const count = countMarker(content, marker);
    if (count === 0) error(`${path}: the marker "// start-stack:${marker}" is missing.`);
    if (count > 1) error(`${path}: the marker "// start-stack:${marker}" appears ${count} times.`);
  }

  // 2. Manifiesto y carpetas
  const layout = MODULE_LAYOUT[architecture];
  const listed = Array.isArray(app[layout.list]) ? (app[layout.list] as string[]) : [];
  const onDisk = modulesOnDisk(dir, layout).filter((dir) => !layout.ignore.includes(dir));
  for (const name of listed) {
    if (!onDisk.includes(name)) {
      error(
        `.scaffold.json lists "${name}" in "${layout.list}" but ${layout.dir}/${name} does not exist.`,
      );
    }
  }
  for (const dir of onDisk) {
    if (!listed.includes(dir)) {
      warning(`${layout.dir}/${dir} is not listed in "${layout.list}" of .scaffold.json.`);
    }
  }

  // 3. Cada módulo añadido está conectado: modelo, composición y migración
  const composition = read(dir, "src/composition.ts") ?? "";
  const schema = read(dir, "prisma/schema.prisma") ?? "";
  const migrations = join(dir, "prisma/migrations");
  const migrationSql = existsSync(migrations)
    ? subdirectories(dir, "prisma/migrations")
        .map((name) => read(dir, `prisma/migrations/${name}/migration.sql`) ?? "")
        .join("\n")
    : "";
  for (const name of listed.filter((item) => !layout.base.includes(item))) {
    let names;
    try {
      names = namesOf(buildSpec({ module: name, fields: [] }));
    } catch {
      warning(`"${name}" in .scaffold.json is not a valid module name, so it was not checked.`);
      continue;
    }
    if (!schema.includes(`@@map("${names.moduleSnake}")`)) {
      error(
        `${name}: prisma/schema.prisma has no model mapped to the table "${names.moduleSnake}".`,
      );
    }
    if (!composition.includes(`${names.MODULE_UPPER}_PERMISSIONS`)) {
      error(`${name}: src/composition.ts does not register ${names.MODULE_UPPER}_PERMISSIONS.`);
    }
    if (!composition.includes(`${names.moduleCamel}Router`)) {
      error(`${name}: src/composition.ts does not mount ${names.moduleCamel}Router.`);
    }
    if (!migrationSql.includes(`"${names.moduleSnake}"`)) {
      warning(
        `${name}: no migration creates the table "${names.moduleSnake}". Run: npx prisma migrate dev --name add_${names.moduleSnake}`,
      );
    }
  }
  // 4. Los patrones del manifiesto: válidos para el proyecto y sus piezas siguen conectadas
  const listedPatterns = Array.isArray(manifest["patterns"])
    ? (manifest["patterns"] as string[])
    : [];
  const patterns = listedPatterns.filter((id) => Object.hasOwn(PATTERNS, id));
  for (const id of listedPatterns) {
    if (!patterns.includes(id)) {
      warning(`.scaffold.json lists the unknown pattern "${id}", so it was not checked.`);
    }
  }
  for (const problem of checkPatterns(patterns, { architecture, type })) error(problem);
  for (const id of patterns) {
    for (const check of PATTERNS[id as keyof typeof PATTERNS].checks(architecture)) {
      const content = read(dir, check.path);
      if (content === undefined || !content.includes(check.includes)) {
        error(`${id}: ${check.message} (${check.path}).`);
      }
    }
  }

  // Avisos, no errores: en CI o en producción las variables pueden venir del entorno.
  const api = { content: read(dir, ".env"), path: relative(cwd, join(dir, ".env")) };
  const isFrontend = (value: unknown): value is Exclude<Frontend, "none"> =>
    typeof value === "string" && Object.hasOwn(FRONTEND_INFO, value);
  const web = manifest.apps?.find((candidate) => isFrontend(candidate["framework"]));
  const framework = isFrontend(web?.["framework"]) ? web["framework"] : "react-vite";
  const webFolder = typeof web?.["path"] === "string" ? web["path"] : undefined;
  const webEnv = (folder: string) => ({
    content: read(cwd, join(folder, ".env")),
    local: read(cwd, join(folder, ".env.local")),
    path: join(folder, ".env"),
  });

  // 5. La autenticación del manifiesto: Firebase debe seguir conectado
  const auth = app["auth"] as { strategy?: unknown } | undefined;
  if (auth?.strategy === "firebase") {
    for (const check of firebaseChecks(architecture)) {
      const content = read(dir, check.path);
      if (content === undefined || !content.includes(check.includes)) {
        error(`auth (firebase): ${check.message} (${check.path}).`);
      }
    }
    const credentials = credentialsWarning(api.content, api.path);
    if (credentials) warning(`auth (firebase): ${credentials}`);

    if (webFolder !== undefined) {
      for (const check of FRONTEND_CHECKS[framework]) {
        const path = join(webFolder, check.path);
        if (!read(cwd, path)?.includes(check.includes)) {
          error(`auth (firebase): ${check.message} (${path}).`);
        }
      }
      const settings = webSettingsWarning(
        webEnv(webFolder),
        api,
        FRONTEND_INFO[framework].firebaseSettings,
      );
      if (settings) warning(`auth (firebase): ${settings}`);
    }
  }

  // 6. La web y la API se pueden hablar en local, con cualquier autenticación
  if (webFolder !== undefined) {
    const files = { web: webEnv(webFolder), api };
    const messages =
      framework === "next"
        ? serverConnectionWarnings(files)
        : connectionWarnings({
            ...files,
            viteConfig: read(cwd, join(webFolder, "vite.config.ts")),
          });
    for (const message of messages) {
      warning(`frontend: ${message}`);
    }
  }

  // 7. El secreto compartido con un frontend que tiene servidor propio
  const server = manifest.apps?.find((candidate) => candidate["framework"] === "next");
  const serverEnv = typeof server?.["path"] === "string" ? webEnv(server["path"]) : undefined;
  const effective = serverEnv && {
    path: `${serverEnv.path}.local`,
    // En Next.js, como en Vite, .env.local manda sobre .env: `parseEnv` se queda con la última.
    content:
      serverEnv.content === undefined && serverEnv.local === undefined
        ? undefined
        : `${serverEnv.content ?? ""}\n${serverEnv.local ?? ""}`,
  };
  for (const message of proxySecretWarnings({ web: effective, api })) warning(message);
  return findings;
}

/** `start-stack doctor`: muestra el diagnóstico y devuelve el código de salida. */
export function runDoctor(cwd: string, ui: Ui): number {
  const findings = diagnose(cwd);
  const errors = findings.filter((finding) => finding.level === "error");
  const warnings = findings.filter((finding) => finding.level === "warning");
  for (const finding of errors) ui.error(finding.message);
  for (const finding of warnings) ui.warn(finding.message);
  if (errors.length === 0 && warnings.length === 0) {
    ui.success("Everything is in place.");
  } else {
    ui.info(`${errors.length} problem(s), ${warnings.length} warning(s).`);
  }
  return errors.length > 0 ? 1 : 0;
}
