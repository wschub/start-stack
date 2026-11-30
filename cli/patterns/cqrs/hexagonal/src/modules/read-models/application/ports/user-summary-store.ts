/** Un usuario tal como lo ve el modelo de lectura. Sin contraseña ni datos internos. */
export interface UserSummary {
  publicId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
}

/** Un cambio ya traducido de un mensaje del outbox. */
export type UserChange =
  | { kind: "upsert"; messageId: string; occurredAt: Date; summary: UserSummary }
  | { kind: "delete"; messageId: string; occurredAt: Date; publicId: string };

/** Qué pasó al aplicar un cambio. `duplicate`: ese mensaje ya se aplicó. `stale`: hay algo más reciente. */
export type ProjectionOutcome = "applied" | "duplicate" | "stale";

export interface UserSummaryPageQuery {
  /** Página, empezando en 1. */
  page: number;
  pageSize: number;
  /** Texto a buscar en el correo, el nombre o el apellido, sin distinguir mayúsculas. */
  search?: string | undefined;
}

export interface UserSummaryPage {
  items: UserSummary[];
  total: number;
}

/**
 * El almacén del modelo de lectura. `apply` es idempotente por `messageId` y solo escribe si el cambio es
 * más reciente que lo guardado: un mensaje repetido o viejo no altera nada.
 */
export interface UserSummaryStore {
  apply(change: UserChange): Promise<ProjectionOutcome>;
  list(query: UserSummaryPageQuery): Promise<UserSummaryPage>;
}
