// Los archivos que next-mockup comparte, idénticos, con el frontend de React (la lista: tools/shared-front.json).
// Cada proyecto generado es independiente, así que se copian en vez de publicar un paquete.
//
//   node tools/shared-front.mjs            copia los originales sobre next-mockup
//   node tools/shared-front.mjs --check    solo compara; falla si alguna copia difiere (lo ejecutan las pruebas del CLI)
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { from, to, files, others } = JSON.parse(
  readFileSync(join(root, "tools/shared-front.json"), "utf8"),
);
const pairs = [...files.map((file) => [`${from}/${file}`, `${to}/${file}`]), ...Object.entries(others)];

const different = pairs.filter(([source, copy]) => {
  const target = join(root, copy);
  return !existsSync(target) || !readFileSync(join(root, source)).equals(readFileSync(target));
});

if (process.argv.includes("--check")) {
  for (const [source, copy] of different) console.error(`${copy} no es igual que ${source}`);
  if (different.length > 0) {
    console.error("Cambia el original y ejecuta: node tools/shared-front.mjs");
    process.exit(1);
  }
  console.log(`${pairs.length} archivos iguales.`);
} else {
  for (const [source, copy] of different) {
    mkdirSync(dirname(join(root, copy)), { recursive: true });
    copyFileSync(join(root, source), join(root, copy));
    console.log(`copiado ${copy}`);
  }
}
