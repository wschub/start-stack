import type {
  ProjectionOutcome,
  UserChange,
  UserSummaryStore,
} from "../ports/user-summary-store.ts";

/** Un mensaje tal como lo entrega el broker del outbox: identificador estable, tema y cuerpo. */
export interface ProjectionMessage {
  id: string;
  topic: string;
  payload: unknown;
}

/** Temas de identity que cambian el resumen de un usuario. Los eventos llevan el estado completo. */
const SUMMARY_EVENTS = ["user.registered", "user.status_changed", "user.profile_updated"] as const;

function field(payload: unknown, name: string): string {
  const value =
    typeof payload === "object" && payload !== null ? Reflect.get(payload, name) : undefined;
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`The projection message has no valid "${name}"`);
  }
  return value;
}

function instant(payload: unknown): Date {
  const date = new Date(field(payload, "occurredAt"));
  if (Number.isNaN(date.getTime()))
    throw new Error('The projection message has no valid "occurredAt"');
  return date;
}

/**
 * Proyecta los eventos de identity sobre el modelo de lectura de usuarios. Un evento de identity llega
 * al outbox dentro de la misma transacción que el cambio que lo provoca. Otros temas se ignoran.
 */
export class ProjectUserSummary {
  private readonly store: UserSummaryStore;

  constructor(deps: { store: UserSummaryStore }) {
    this.store = deps.store;
  }

  async execute(message: ProjectionMessage): Promise<ProjectionOutcome | "ignored"> {
    if (!(SUMMARY_EVENTS as readonly string[]).includes(message.topic)) return "ignored";
    const { payload } = message;
    return this.store.apply({
      kind: "upsert",
      messageId: message.id,
      occurredAt: instant(payload),
      summary: {
        publicId: field(payload, "userId"),
        email: field(payload, "email"),
        firstName: field(payload, "firstName"),
        lastName: field(payload, "lastName"),
        status: field(payload, "status"),
      },
    } satisfies UserChange);
  }
}
