import type { UseCase } from "../use-case.ts";
import type {
  ProjectionOutcome,
  UserChange,
  UserSummaryStore,
} from "./ports/user-summary-store.ts";

/** Un mensaje tal como lo entrega el broker: identificador estable, tema y cuerpo. */
export interface ProjectionMessage {
  id: string;
  topic: string;
  payload: unknown;
}

const USER_CHANGED = "user.changed";
const USER_DELETED = "user.deleted";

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
 * Traduce los mensajes de usuarios a cambios del modelo de lectura. Solo entiende `user.changed` (estado
 * completo) y `user.deleted`; cualquier otro tema se ignora.
 */
export class ProjectUserChange implements UseCase<
  ProjectionMessage,
  ProjectionOutcome | "ignored"
> {
  private readonly store: UserSummaryStore;

  constructor(deps: { store: UserSummaryStore }) {
    this.store = deps.store;
  }

  async execute(message: ProjectionMessage): Promise<ProjectionOutcome | "ignored"> {
    if (message.topic === USER_CHANGED) {
      const { payload } = message;
      return this.store.apply({
        kind: "upsert",
        messageId: message.id,
        occurredAt: instant(payload),
        summary: {
          publicId: field(payload, "publicId"),
          email: field(payload, "email"),
          firstName: field(payload, "firstName"),
          lastName: field(payload, "lastName"),
          status: field(payload, "status"),
        },
      } satisfies UserChange);
    }
    if (message.topic === USER_DELETED) {
      return this.store.apply({
        kind: "delete",
        messageId: message.id,
        occurredAt: instant(message.payload),
        publicId: field(message.payload, "publicId"),
      });
    }
    return "ignored";
  }
}
