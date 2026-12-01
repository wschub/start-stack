/**
 * Actualiza los componentes de shadcn/ui copiados en src/components/ui.
 *
 *   npm run ui:update                 # vuelve a copiar con la versión fijada en shadcn.lock.json
 *   npm run ui:update -- --version X  # sube (o baja) la versión del CLI de shadcn
 *   npm run ui:check                  # solo comprueba que nada se editó a mano (sin red)
 *
 * Para añadir un componente: añade su nombre a «components» en shadcn.lock.json y ejecuta ui:update.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALLOWED_LICENSES,
  LOCK_PATH,
  ROOT,
  currentHashes,
  drift,
  readLock,
  type ShadcnLock,
} from "./shadcn-lib.ts";

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.status !== 0) throw new Error(`Falló: ${command} ${args.join(" ")}`);
  return result.stdout.trim();
}

function check(): void {
  const lock = readLock();
  const { changed, added, missing } = drift(lock);
  if (changed.length + added.length + missing.length === 0) {
    console.log(
      `shadcn/ui ${lock.shadcn}: ${Object.keys(lock.files).length} archivos sin cambios.`,
    );
    return;
  }
  for (const [label, files] of [
    ["editados", changed],
    ["nuevos", added],
    ["que faltan", missing],
  ] as const) {
    if (files.length > 0) console.error(`Archivos ${label}: ${files.join(", ")}`);
  }
  console.error(
    "Ejecuta «npm run ui:update» para restaurarlos, o revisa el cambio y vuelve a generar el lock.",
  );
  process.exit(1);
}

function update(): void {
  const lock = readLock();
  const flag = process.argv.indexOf("--version");
  const version = flag > -1 ? process.argv[flag + 1] : lock.shadcn;
  if (!version || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("Usa --version con una versión exacta (p. ej. 4.23.1).");

  const license = run("npm", ["view", `shadcn@${version}`, "license"]);
  if (!(ALLOWED_LICENSES as readonly string[]).includes(license)) {
    throw new Error(`La licencia de shadcn@${version} es «${license}», que no está permitida.`);
  }

  // El CLI añade variables de tema a index.css: se conserva el nuestro.
  const css = join(ROOT, "src/index.css");
  const backup = `${css}.bak`;
  copyFileSync(css, backup);
  try {
    run("npx", ["--yes", `shadcn@${version}`, "add", ...lock.components, "--overwrite", "--yes"]);
  } finally {
    copyFileSync(backup, css);
    rmSync(backup);
  }
  run("npx", ["prettier", "--write", "src/components/ui", "src/hooks"]);

  const next: ShadcnLock = {
    shadcn: version,
    license,
    components: lock.components,
    files: currentHashes(),
  };
  writeFileSync(LOCK_PATH, `${JSON.stringify(next, null, 2)}\n`);
  console.log(
    `shadcn/ui ${version} (${license}): ${Object.keys(next.files).length} archivos copiados.`,
  );
  console.log("Revisa «git diff» y ejecuta «npm run verify».");
}

const command = process.argv[2];
if (command === "check") check();
else if (command === "update") update();
else {
  console.error("Uso: node scripts/shadcn.ts <check|update> [--version X.Y.Z]");
  process.exit(1);
}
