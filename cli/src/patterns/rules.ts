import { UserError } from "../errors.ts";
import type { SelectOption } from "../ui.ts";
import { type Architecture, stepById } from "../registry.ts";
import { orderByRequirements, type Pattern, type ProjectType } from "./pattern.ts";
import { PATTERNS } from "./registry.ts";

/** Lo que se quiere construir: un patrón puede soportar unas arquitecturas y tipos y no otros. */
export interface Target {
  architecture: Architecture;
  type: ProjectType;
}

/** Patrones por identificador. El real es `PATTERNS`; las pruebas pasan uno de mentira. */
export type Registry = Readonly<Record<string, Pattern>>;

function architectureLabel(architecture: Architecture): string {
  return (
    stepById("architecture").choices.find((choice) => choice.value === architecture)?.label ??
    architecture
  );
}

/** Por qué un patrón no encaja con el destino, o undefined si encaja. */
function unsupported(pattern: Pattern, target: Target): string | undefined {
  if (!pattern.supports.architectures.includes(target.architecture)) {
    return `The pattern "${pattern.id}" is not available for ${target.architecture} projects.`;
  }
  if (!pattern.supports.types.includes(target.type)) {
    return `The pattern "${pattern.id}" is not available for ${target.type} projects.`;
  }
  return undefined;
}

/**
 * Comprueba un conjunto de patrones contra un destino: que existan, que no estén repetidos, que cada uno
 * soporte el destino, que no choquen entre sí y que cada requisito esté en el conjunto. No escribe nada.
 * Devuelve los problemas en texto; lista vacía = válido.
 */
export function checkPatterns(
  ids: readonly string[],
  target: Target,
  registry: Registry = PATTERNS,
): string[] {
  const problems: string[] = [];
  const known: Pattern[] = [];
  for (const id of ids) {
    const pattern = registry[id];
    if (pattern) known.push(pattern);
    else
      problems.push(
        `Unknown pattern "${id}". Valid patterns: ${Object.keys(registry).join(", ")}.`,
      );
  }
  if (new Set(ids).size !== ids.length) problems.push("A pattern was given more than once.");

  const chosen = new Set(ids);
  for (const pattern of known) {
    const reason = unsupported(pattern, target);
    if (reason) problems.push(reason);
    for (const required of pattern.requires) {
      if (!chosen.has(required))
        problems.push(`The pattern "${pattern.id}" requires "${required}".`);
    }
    for (const conflict of pattern.conflicts) {
      if (chosen.has(conflict)) {
        problems.push(`The patterns "${pattern.id}" and "${conflict}" cannot be combined.`);
      }
    }
  }
  return [...new Set(problems)];
}

/**
 * Lo que `create` hace con los patrones pedidos: añade los que requieren, valida el conjunto y lo deja en
 * orden de aplicación. Si algo no se puede (no soportado, conflicto, desconocido), lanza un UserError con
 * todos los problemas y no se ha escrito nada.
 */
export function resolvePatterns(
  ids: readonly string[],
  target: Target,
  registry: Registry = PATTERNS,
): { ids: string[]; added: string[] } {
  const chosen = [...ids];
  const added: string[] = [];
  for (let index = 0; index < chosen.length; index += 1) {
    const id = chosen[index] ?? "";
    for (const required of registry[id]?.requires ?? []) {
      if (!chosen.includes(required)) {
        chosen.push(required);
        added.push(required);
      }
    }
  }
  const problems = checkPatterns(chosen, target, registry);
  if (problems.length > 0) throw new UserError(problems.join("\n"));
  return { ids: orderByRequirements(chosen, registry), added };
}

/** Avisos de los patrones elegidos para este destino. Se muestran, pero no bloquean. */
export function advisoriesFor(
  ids: readonly string[],
  target: Target,
  registry: Registry = PATTERNS,
): string[] {
  return ids.flatMap((id) => {
    const advisory = registry[id]?.advisories[target.architecture];
    return advisory === undefined ? [] : [`${id}: ${advisory}`];
  });
}

/** Opciones del asistente: las que no encajan aparecen desactivadas, con el motivo en la pista. */
export function patternOptions(target: Target, registry: Registry = PATTERNS): SelectOption[] {
  return Object.values(registry).map((pattern) => {
    const reason = unsupported(pattern, target);
    const hint =
      reason === undefined
        ? pattern.summary
        : pattern.supports.architectures.includes(target.architecture)
          ? `not available for ${target.type} projects`
          : `not available with ${architectureLabel(target.architecture)}`;
    return { value: pattern.id, label: pattern.label, hint, disabled: reason !== undefined };
  });
}
