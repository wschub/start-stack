import { UserError } from "../errors.ts";
import { type Frontend, FRONTEND_INFO, renderFrontend } from "../frontend.ts";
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

type Difference = Pick<Layer["manifest"], "replaced" | "added" | "deleted"> & { files: Tree };

/** Lo que el proyecto de prueba tiene distinto del generado sin variante. */
function difference(
  variantTree: Tree,
  base: Tree,
  template: Tree,
  unrenderFile: (path: string, content: Buffer, templateContent: Buffer | undefined) => Buffer,
): Difference {
  if (!variantTree.has("package.json")) {
    throw new UserError(
      "The project to derive from has no package.json: is it a generated project?",
    );
  }
  const replaced: Record<string, string> = {};
  const added: string[] = [];
  const deleted: string[] = [];
  const files: Tree = new Map();

  for (const [path, content] of variantTree) {
    if (GENERATED_ONLY.has(path)) continue;
    const before = base.get(path);
    if (before?.equals(content)) continue;
    const templateContent = template.get(path);
    files.set(path, unrenderFile(path, content, templateContent));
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
    replaced: Object.fromEntries(Object.entries(replaced).sort(([a], [b]) => a.localeCompare(b))),
    added: added.sort(),
    deleted: deleted.sort(),
    files,
  };
}

/**
 * Deriva la capa de una variante por diferencia: genera el proyecto `jwt` con los mismos valores y lo
 * compara con el proyecto de prueba. Lo que difiere es la capa.
 */
export function deriveLayer(input: DeriveInput): Layer {
  const { variantTree, architecture, template } = input;
  const base = renderProject(template, {
    name: input.name,
    architecture,
    docker: true,
    dbPort: input.dbPort,
    cliVersion: input.cliVersion,
    jwtSecret: "x",
  });
  const { files, ...changes } = difference(variantTree, base, template, (path, content, original) =>
    unrender(path, content, input, original),
  );
  return { manifest: { variant: input.variant ?? "firebase", architecture, ...changes }, files };
}

export interface DeriveFrontendInput {
  /** Archivos del frontend generado de prueba (ya con los cambios de la variante). */
  variantTree: Tree;
  frontend: Exclude<Frontend, "none">;
  /** Nombre con el que se generó. */
  name: string;
  /** La plantilla de la maqueta del frontend. */
  template: Tree;
  variant?: VariantId;
}

/** Lo mismo sobre un frontend: al generar solo cambian el nombre y `prepare`. */
export function deriveFrontendLayer(input: DeriveFrontendInput): Layer {
  const { variantTree, frontend, name, template } = input;
  const { mockup } = FRONTEND_INFO[frontend];
  const base = renderFrontend(template, { name, mockup });
  const { files, ...changes } = difference(variantTree, base, template, (path, content, original) => {
    if (!isText(content)) return content;
    // Como al generar: en el lockfile solo cambia el campo `name`.
    const [from, to] =
      path === "package-lock.json"
        ? [`"name": "${name}"`, `"name": "${mockup}"`]
        : [name, mockup];
    let text = content.toString("utf8").split(from).join(to);
    const prepare = original && /"prepare": "[^"]*"/.exec(original.toString("utf8"))?.[0];
    if (path === "package.json" && prepare) text = text.replace(/"prepare": "[^"]*"/, prepare);
    return Buffer.from(text);
  });
  return { manifest: { variant: input.variant ?? "firebase", frontend, ...changes }, files };
}
