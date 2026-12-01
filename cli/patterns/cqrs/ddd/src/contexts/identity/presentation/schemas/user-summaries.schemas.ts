import type { ListSpec } from "../../../../shared/http/list-query.ts";

/**
 * Lo que `GET /users/summaries` permite ordenar y filtrar: solo las columnas del modelo de lectura (no tiene
 * roles ni fechas de alta). `q` busca en correo, nombre y apellido. Todo lo demás es un 400.
 */
export const userSummaryListSpec: ListSpec = {
  sortable: ["email", "firstName", "lastName", "status"],
  defaultSort: [{ field: "email", direction: "asc" }],
  filters: { status: { type: "enum", values: ["ACTIVE", "INACTIVE"] } },
};
