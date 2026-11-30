import { type RequestHandler, Router } from "express";
import { z } from "zod";
import type { ListUserSummaries } from "../../application/use-cases/list-user-summaries.use-case.ts";
import { parseBody } from "../../../../shared/http/validate.ts";

/** Lo que `GET /users/summaries` acepta en la consulta. Igual que `GET /users`. */
const querySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().max(100).optional(),
  })
  .strict();

export interface UserSummariesRouterDeps {
  listUserSummaries: ListUserSummaries;
  authenticate: RequestHandler;
  authorize: (permission: string) => RequestHandler;
}

/**
 * `GET /users/summaries`: lectura del modelo de lectura de usuarios. Se monta antes que el router de
 * `/users`, así que `summaries` nunca se toma por un `:id`.
 */
export function createUserSummariesRouter(deps: UserSummariesRouterDeps): Router {
  const router = Router();
  const list: RequestHandler = async (req, res) => {
    const query = parseBody(querySchema, req.query);
    res.json(await deps.listUserSummaries.execute(query));
  };
  router.get("/users/summaries", [deps.authenticate, deps.authorize("users:read")], list);
  return router;
}
