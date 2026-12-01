/**
 * Copia la fuente única del contrato de listados (`docs/list-contract.md`, en la raíz del repositorio) a
 * `<maqueta>/docs/list-contract.md` de las cuatro maquetas, para que viaje a los proyectos generados.
 * `--check` no escribe: sale con 1 si alguna copia difiere (lo vigila también una prueba del CLI).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MOCKUPS = ["hex-mockup", "ddd-mockup", "clean-mockup", "mvc-mockup"] as const;
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = join(root, "docs", "list-contract.md");

export function outdatedCopies(): string[] {
  const expected = readFileSync(source, "utf8");
  return MOCKUPS.filter((mockup) => {
    const copy = join(root, mockup, "docs", "list-contract.md");
    return !existsSync(copy) || readFileSync(copy, "utf8") !== expected;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outdated = outdatedCopies();
  if (process.argv.includes("--check")) {
    if (outdated.length > 0) {
      console.error(`Out of date: ${outdated.join(", ")}. Run: npm run sync-contract-doc`);
      process.exit(1);
    }
  } else {
    for (const mockup of outdated) {
      mkdirSync(join(root, mockup, "docs"), { recursive: true });
      copyFileSync(source, join(root, mockup, "docs", "list-contract.md"));
      console.log(`${mockup}/docs/list-contract.md`);
    }
  }
}
