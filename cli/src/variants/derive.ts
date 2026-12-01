import { UserError } from "../errors.ts";
import { identifierReplacements, renderProject } from "../generate.ts";
import type { Architecture } from "../registry.ts";
import type { Tree } from "../template.ts";
import { hashOf, type Layer, type VariantId } from "./layer.ts";

export interface DeriveInput {
  /** Archivos de un proyecto generado de prueba (ya con los cambios de la variante). */
  variantTree: Tree;
  architecture: Architecture;
  /** Nombre, puerto y versión con los que se generó ese proyecto. */
  name: string;
  dbPort: number;
  cliVersion: string;
  /** La plantilla de la maqueta (sin variante). */
  template: Tree;
  variant?: VariantId;
}

/** Archivos que genera `create` y que no forman parte de la plantilla. */
const GENERATED_ONLY = new Set([".env"]);

const isText = (content: Buffer): boolean => !content.includes(0);

/**
 * Devuelve a un archivo del proyecto generado su forma de plantilla: invierte lo que `renderProject` hace
 * al generar (nombres, usuario y puerto de la base de datos, `prepare`, versión del CLI y Docker del
 * manifiesto). Lo que no cambió respecto al proyecto `jwt` no pasa por aquí.
 */
function unrender(
  path: string,
  content: Buffer,
  input: DeriveInput,
  templateContent: Buffer | undefined,
): Buffer {
  if (!isText(content)) return content;
  // El lockfile solo lleva el nombre del proyecto (como al generar).
  const pairs = identifierReplacements(input.architecture, input.name, input.dbPort);
  let text = content.toString("utf8");
  for (const [mockup, generated] of path === "package-lock.json" ? pairs.slice(0, 1) : pairs) {
    text = text.split(generated).join(mockup);
  }

  const original = templateContent?.toString("utf8");
  if (path === "package.json") {
    const prepare = original && /"prepare": "[^"]*"/.exec(original)?.[0];
    if (prepare) text = text.replace(/"prepare": "[^"]*"/, prepare);
  }
  if (path === ".scaffold.json" && original) {
    const version = /"cliVersion": "[^"]*"/.exec(original)?.[0];
    const docker = /"docker": (true|false)/.exec(original)?.[0];
    if (version) text = text.replace(/"cliVersion": "[^"]*"/, version);
    if (docker) text = text.replace(/"docker": (true|false)/, docker);
  }
  return Buffer.from(text);
}

/**
 * Deriva la capa de una variante por diferencia: genera el proyecto `jwt` con los mismos valores y lo
 * compara con el proyecto de prueba. Lo que difiere es la capa.
 */
export function deriveLayer(input: DeriveInput): Layer {
  const { variantTree, architecture, template } = input;
  if (!variantTree.has("package.json")) {
    throw new UserError(
      "The project to derive from has no package.json: is it a generated project?",
    );
  }
  const base = renderProject(template, {
    name: input.name,
    architecture,
    docker: true,
    dbPort: input.dbPort,
    cliVersion: input.cliVersion,
    jwtSecret: "x",
  });

  const replaced: Record<string, string> = {};
  const added: string[] = [];
  const deleted: string[] = [];
  const files: Tree = new Map();

  for (const [path, content] of variantTree) {
    if (GENERATED_ONLY.has(path)) continue;
    const before = base.get(path);
    if (before?.equals(content)) continue;
    const templateContent = template.get(path);
    files.set(path, unrender(path, content, input, templateContent));
    if (before) {
      if (!templateContent)
        throw new UserError(`${path} is not in the template: rename it by hand.`);
      replaced[path] = hashOf(templateContent);
    } else {
      added.push(path);
    }
  }
  for (const path of base.keys()) {
    if (GENERATED_ONLY.has(path) || variantTree.has(path)) continue;
    deleted.push(path);
  }

  return {
    manifest: {
      variant: input.variant ?? "firebase",
      architecture,
      replaced: Object.fromEntries(Object.entries(replaced).sort(([a], [b]) => a.localeCompare(b))),
      added: added.sort(),
      deleted: deleted.sort(),
    },
    files,
  };
}
