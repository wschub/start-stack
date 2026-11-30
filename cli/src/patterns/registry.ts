import { UserError } from "../errors.ts";
import { CQRS } from "./cqrs.ts";
import { OUTBOX } from "./outbox.ts";
import { orderByRequirements, PATTERN_IDS, type Pattern, type PatternId } from "./pattern.ts";

export const PATTERNS: Record<PatternId, Pattern> = { outbox: OUTBOX, cqrs: CQRS };

/** Patrones previstos que todavía no existen: el asistente los muestra como "coming soon". */
export const COMING_PATTERNS: readonly { label: string; hint: string }[] = [
  { label: "Cloud Tasks", hint: "cola gestionada de Google Cloud, como adaptador del outbox" },
  { label: "Kafka", hint: "broker de eventos, como adaptador del outbox" },
  { label: "Saga", hint: "transacciones largas entre servicios con compensaciones" },
];

export function patternById(id: string): Pattern {
  const found = PATTERN_IDS.find((candidate) => candidate === id);
  if (!found) {
    throw new UserError(`Unknown pattern "${id}". Valid patterns: ${PATTERN_IDS.join(", ")}.`);
  }
  return PATTERNS[found];
}

/** Orden de aplicación de los patrones del registro real: cada uno después de los que requiere. */
export function inApplicationOrder(ids: readonly PatternId[]): PatternId[] {
  return orderByRequirements(ids, PATTERNS) as PatternId[];
}
