import { type RequestHandler, Router } from "express";
import { USERS_PERMISSION } from "../../application/users-permissions.ts";
import {
  createUserSummariesController,
  type UserSummariesControllerDeps,
} from "../controllers/user-summaries.controller.ts";

export interface UserSummariesRouterDeps extends UserSummariesControllerDeps {
  authenticate: RequestHandler;
  authorize: (permission: string) => RequestHandler;
}

/**
 * `GET /users/summaries`: lectura del modelo de lectura de usuarios. Se monta antes que el router de
 * `/users`, así que `summaries` nunca se toma por un `:id`.
 */
export function createUserSummariesRouter(deps: UserSummariesRouterDeps): Router {
  const router = Router();
  const controller = createUserSummariesController(deps);
  router.get(
    "/users/summaries",
    [deps.authenticate, deps.authorize(USERS_PERMISSION.read)],
    controller.list,
  );
  return router;
}
