import { type RequestHandler, Router } from "express";
import { parseListQuery } from "../../../../shared/http/list-query.ts";
import type { ListSpec } from "../../../../shared/http/list-query.ts";
import type { ListUserSummaries } from "../../application/use-cases/list-user-summaries.use-case.ts";

/**
 * Lo que `GET /users/summaries` permite ordenar y filtrar: solo las columnas del modelo de lectura (no tiene
 * roles ni fechas de alta). `q` busca en correo, nombre y apellido. Todo lo demás es un 400.
 */
export const userSummaryListSpec: ListSpec = {
  sortable: ["email", "firstName", "lastName", "status"],
  defaultSort: [{ field: "email", direction: "asc" }],
  filters: { status: { type: "enum", values: ["ACTIVE", "INACTIVE"] } },
};

export interface UserSummariesRouterDeps {
  listUserSummaries: ListUserSummaries;
  authenticate: RequestHandler;
  authorize: (permission: string) => RequestHandler;
}

/**
 * `GET /users/summaries`: lectura del modelo de lectura de usuarios, con el contrato común de listados. Se
 * monta antes que el router de `/users`, así que `summaries` nunca se toma por un `:id`.
 */
export function createUserSummariesRouter(deps: UserSummariesRouterDeps): Router {
  const router = Router();
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.listUserSummaries.execute(parseListQuery(req.query, userSummaryListSpec)));
  };
  router.get("/users/summaries", [deps.authenticate, deps.authorize("users:read")], list);
  return router;
}
