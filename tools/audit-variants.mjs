// Audita las dependencias de los lockfiles de las variantes del CLI (cli/variants/<variante>/<arquitectura>/files/) y
// de next-mockup.
//
//   node tools/audit-variants.mjs                 producción, falla con una vulnerabilidad alta o crítica
//   node tools/audit-variants.mjs --include-dev   informe con desarrollo incluido (el workflow añade `|| true`)
//   --root <carpeta>                              otra raíz de variantes, y solo ella (las pruebas)
//
// Esos lockfiles no los audita nadie más: las maquetas no llevan lo que añade una variante (firebase-admin) y el
// proyecto generado se audita solo en su propio CI, cuando el usuario ya lo tiene. `npm audit --package-lock-only`
// no instala nada: basta una copia de package.json y package-lock.json en una carpeta temporal.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const includeDev = args.includes("--include-dev");
const rootAt = args.indexOf("--root");
const root =
  rootAt === -1
    ? join(dirname(fileURLToPath(import.meta.url)), "..", "cli", "variants")
    : (args[rootAt + 1] ?? "");

const directories = (path) =>
  existsSync(path)
    ? readdirSync(path)
        .filter((name) => statSync(join(path, name)).isDirectory())
        .sort()
    : [];

// Todas las que haya: una arquitectura o variante nueva queda cubierta sin tocar este archivo.
const variants = directories(root).flatMap((variant) =>
  directories(join(root, variant)).map((architecture) => ({
    name: `${variant}/${architecture}`,
    files: join(root, variant, architecture, "files"),
  })),
);

if (variants.length === 0) {
  console.error(`No hay ninguna variante en ${root}: no se ha auditado nada.`);
  process.exit(1);
}

const targets =
  rootAt === -1
    ? [
        ...variants,
        {
          name: "next-mockup",
          files: join(dirname(fileURLToPath(import.meta.url)), "..", "next-mockup"),
        },
      ]
    : variants;

const npmArgs = includeDev
  ? ["audit", "--package-lock-only", "--include=dev"]
  : ["audit", "--package-lock-only", "--omit=dev", "--audit-level=high"];

const failed = [];
for (const { name, files } of targets) {
  console.log(`== ${name}`);
  if (!existsSync(join(files, "package.json")) || !existsSync(join(files, "package-lock.json"))) {
    console.error(`${name}: falta package.json o package-lock.json en ${files}.`);
    failed.push(name);
    continue;
  }
  const work = mkdtempSync(join(tmpdir(), "audit-variant-"));
  try {
    for (const file of ["package.json", "package-lock.json"]) {
      copyFileSync(join(files, file), join(work, file));
    }
    const result = spawnSync("npm", npmArgs, { cwd: work, encoding: "utf8" });
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    if (result.status !== 0) failed.push(name);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (failed.length > 0) {
  console.error(`\nCon problemas: ${failed.join(", ")}.`);
  process.exit(1);
}
console.log(`\n${targets.length} lockfiles auditados.`);
