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
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALLOWED_LICENSES,
  HOOKS_DIR,
  LOCK_PATH,
  ROOT,
  UI_DIR,
  vendoredFiles,
  currentHashes,
  drift,
  readLock,
  readProjectFile,
  rerouteCn,
  themeAliasProblems,
  assertCnRerouted,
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
  const aliasProblems = themeAliasProblems(readProjectFile);
  if (aliasProblems.length > 0) {
    for (const problem of aliasProblems) console.error(problem);
    process.exit(1);
  }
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

  const hooksBefore = new Set(vendoredFiles().filter((f) => f.startsWith(`${HOOKS_DIR}/`)));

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
  // Lo que shadcn copió: todo src/components/ui y, de src/hooks, lo que ya estaba en el lock más lo
  // que acaba de crear (el código propio de src/hooks no entra).
  const copied = vendoredFiles().filter(
    (f) => f.startsWith(`${UI_DIR}/`) || f in lock.files || !hooksBefore.has(f),
  );
  // El registro importa «cn» del paquete homónimo (aliases.utils se ignora): se reencamina a
  // @/lib/utils, que es nuestro y reexporta ese mismo `cn`.
  let rerouted = 0;
  for (const file of copied) {
    const path = join(ROOT, file);
    const original = readFileSync(path, "utf8");
    const { text, count } = rerouteCn(original);
    rerouted += count;
    if (count > 0) writeFileSync(path, text);
  }
  assertCnRerouted(rerouted);
  run("npx", ["prettier", "--write", ...copied]);

  const next: ShadcnLock = {
    shadcn: version,
    license,
    components: lock.components,
    files: currentHashes(copied),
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
