/**
 * Deriva la capa de una variante (hoy, `firebase`) a partir de un proyecto generado de prueba, por
 * diferencia con el mismo proyecto generado en `jwt`, y la escribe en `variants/<variante>/<arquitectura>`.
 *
 *   node scripts/derive-variant.ts --from /ruta/al/proyecto --architecture hexagonal
 *
 * El proyecto de prueba debe haberse generado con Docker (`create <nombre> -y --no-install --no-database`
 * y después editado). Se leen los archivos que git versiona o deja sin seguir, sin los ignorados.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ARCHITECTURES, type Architecture } from "../src/registry.ts";
import { readTemplate, type Tree } from "../src/template.ts";
import { deriveLayer } from "../src/variants/derive.ts";
import { LAYER_FILES, LAYER_MANIFEST, layerDirectory } from "../src/variants/layer.ts";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    architecture: { type: "string" },
    variant: { type: "string" },
  },
});
const variant = values.variant ?? "firebase";
const architecture = values.architecture as Architecture | undefined;
if (
  !values.from ||
  !architecture ||
  !ARCHITECTURES.includes(architecture) ||
  variant !== "firebase"
) {
  console.error(
    `Usage: node scripts/derive-variant.ts --from <project> --architecture <${ARCHITECTURES.join("|")}>`,
  );
  process.exit(1);
}

const project = resolve(values.from);
const listed = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    cwd: project,
    maxBuffer: 64 * 1024 * 1024,
  },
);
const variantTree: Tree = new Map();
for (const file of listed.toString("utf8").split("\0")) {
  if (file === "") continue;
  try {
    variantTree.set(file, readFileSync(join(project, file)));
  } catch {
    // Archivo borrado del disco pero aún en el índice: no cuenta.
  }
}

const packageJson = JSON.parse(readFileSync(join(project, "package.json"), "utf8")) as {
  name: string;
};
const example = readFileSync(join(project, ".env.example"), "utf8");
const dbPort = Number(/DATABASE_URL="?[^"\n]*:(\d+)\//.exec(example)?.[1]);
const manifest = JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")) as {
  cliVersion: string;
};

const layer = deriveLayer({
  variantTree,
  architecture,
  name: packageJson.name,
  dbPort,
  cliVersion: manifest.cliVersion,
  template: readTemplate(architecture),
});

const out = layerDirectory("firebase", architecture);
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, LAYER_FILES), { recursive: true });
writeFileSync(join(out, LAYER_MANIFEST), `${JSON.stringify(layer.manifest, null, 2)}\n`);
for (const [path, content] of layer.files) {
  const target = join(out, LAYER_FILES, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
console.log(
  `${architecture}: ${Object.keys(layer.manifest.replaced).length} replaced, ` +
    `${layer.manifest.added.length} added, ${layer.manifest.deleted.length} deleted → ${out}`,
);
