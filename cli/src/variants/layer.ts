import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { UserError } from "../errors.ts";
import type { Frontend } from "../frontend.ts";
import type { Architecture } from "../registry.ts";
import { CLI_ROOT, type Tree } from "../template.ts";

/**
 * Una variante (por ahora, `firebase`) no es un patrón: es una capa de transformación sobre la plantilla
 * de una arquitectura, como `--no-docker`. Se guarda como la diferencia con el proyecto `jwt`: archivos
 * reemplazados, añadidos y borrados. Cada archivo reemplazado lleva el hash de la versión de la maqueta
 * sobre la que se derivó: si la maqueta cambia, la capa se niega a aplicarse hasta que se derive de nuevo.
 */
export type VariantId = "firebase";

export interface LayerManifest {
  variant: VariantId;
  /** La plantilla sobre la que va: la de una arquitectura del backend o la de un frontend. */
  architecture?: Architecture;
  frontend?: Exclude<Frontend, "none">;
  /** Ruta de la plantilla → sha256 de su contenido en la maqueta (la base de la deriva). */
  replaced: Record<string, string>;
  added: string[];
  deleted: string[];
}

export interface Layer {
  manifest: LayerManifest;
  /** Contenido nuevo de los archivos reemplazados y añadidos, por ruta de la plantilla. */
  files: Tree;
}

export const LAYER_MANIFEST = "layer.json";
export const LAYER_FILES = "files";

export function hashOf(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Nombre de la carpeta de una capa: la arquitectura, o `front-<frontend>`. */
export type LayerTarget = Architecture | `front-${Exclude<Frontend, "none">}`;

export function layerDirectory(variant: VariantId, target: LayerTarget): string {
  return join(CLI_ROOT, "variants", variant, target);
}

function walk(dir: string, root: string, tree: Tree): void {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, root, tree);
    else tree.set(relative(root, path).split(sep).join("/"), readFileSync(path));
  }
}

/** Lee la capa de una variante, o undefined si esa arquitectura todavía no la tiene. */
export function readLayer(variant: VariantId, target: LayerTarget): Layer | undefined {
  const dir = layerDirectory(variant, target);
  if (!existsSync(join(dir, LAYER_MANIFEST))) return undefined;
  const manifest = JSON.parse(readFileSync(join(dir, LAYER_MANIFEST), "utf8")) as LayerManifest;
  const files: Tree = new Map();
  if (existsSync(join(dir, LAYER_FILES)))
    walk(join(dir, LAYER_FILES), join(dir, LAYER_FILES), files);
  return { manifest, files };
}

/** Arquitecturas que ya tienen la capa de una variante. */
export function supportedArchitectures(
  variant: VariantId,
  architectures: readonly Architecture[],
): Architecture[] {
  return architectures.filter((architecture) => readLayer(variant, architecture) !== undefined);
}

/**
 * Aplica la capa sobre una plantilla y devuelve un árbol nuevo. Comprueba antes de tocar nada que la
 * maqueta sigue siendo la sobre la que se derivó la capa.
 */
export function applyLayer(template: Tree, layer: Layer): Tree {
  const { manifest, files } = layer;
  const problems: string[] = [];

  for (const [path, base] of Object.entries(manifest.replaced)) {
    const current = template.get(path);
    if (!current) problems.push(`${path}: the layer replaces it but the template no longer has it`);
    else if (hashOf(current) !== base) {
      problems.push(`${path}: the template changed after the layer was derived`);
    }
    if (!files.has(path)) problems.push(`${path}: the layer has no content for it`);
  }
  for (const path of manifest.deleted) {
    if (!template.has(path))
      problems.push(`${path}: the layer deletes it but the template lacks it`);
  }
  for (const path of manifest.added) {
    if (template.has(path))
      problems.push(`${path}: the layer adds it but the template already has it`);
    if (!files.has(path)) problems.push(`${path}: the layer has no content for it`);
  }
  if (problems.length > 0) {
    throw new UserError(
      `The ${manifest.variant} layer for ${manifest.architecture ?? `front-${manifest.frontend}`} ` +
        "is out of date with its template:\n" +
        problems.map((problem) => `  - ${problem}`).join("\n") +
        `\nDerive it again from a generated project (npm run derive-variant).`,
    );
  }

  const result: Tree = new Map(template);
  for (const path of manifest.deleted) result.delete(path);
  for (const path of [...Object.keys(manifest.replaced), ...manifest.added]) {
    const content = files.get(path);
    if (content) result.set(path, content);
  }
  return result;
}

/** Aplica la capa de una variante a la plantilla de una arquitectura, o explica por qué no se puede. */
export function applyVariant(template: Tree, variant: VariantId, architecture: Architecture): Tree {
  const layer = readLayer(variant, architecture);
  if (!layer) {
    throw new UserError(`The ${variant} variant is not available for "${architecture}" yet.`);
  }
  return applyLayer(template, layer);
}

/** Igual, sobre la plantilla de un frontend. */
export function applyFrontendVariant(
  template: Tree,
  variant: VariantId,
  frontend: Exclude<Frontend, "none">,
): Tree {
  const layer = readLayer(variant, `front-${frontend}`);
  if (!layer) throw new UserError(`The ${variant} variant is not available for "${frontend}" yet.`);
  return applyLayer(template, layer);
}
