import { type RequestHandler, Router } from "express";
import {
  createUsersController,
  type UsersControllerDeps,
} from "../controllers/users.controller.ts";
import { USERS_PERMISSION } from "../permissions/users.ts";

export interface UsersRouterDeps extends UsersControllerDeps {
  /** La autenticación y los permisos los construye composition.ts; este módulo no los conoce. */
  authenticate: RequestHandler;
  authorize: (permission: string) => RequestHandler;
}

export function createUsersRouter(deps: UsersRouterDeps): Router {
  const router = Router();
  const controller = createUsersController(deps);
  const read = [deps.authenticate, deps.authorize(USERS_PERMISSION.read)];
  const manage = [deps.authenticate, deps.authorize(USERS_PERMISSION.manage)];
  const update = [deps.authenticate, deps.authorize(USERS_PERMISSION.update)];

  router.get("/users", read, controller.list);
  router.post("/users", manage, controller.create);
  router.get("/users/:id", read, controller.get);
  router.patch("/users/:id", update, controller.update);
  router.patch("/users/:id/status", update, controller.changeStatus);

  return router;
}
