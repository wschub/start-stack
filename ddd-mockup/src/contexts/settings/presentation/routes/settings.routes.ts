import { type RequestHandler, Router } from "express";
import { SETTINGS_PERMISSION } from "../../application/settings-permissions.ts";
import {
  createSettingsController,
  type SettingsControllerDeps,
} from "../controllers/settings.controller.ts";

export interface SettingsRouterDeps extends SettingsControllerDeps {
  /**
   * La autenticación y los permisos los gestiona otro módulo (auth). Este los recibe ya construidos desde
   * composition.ts, sin importar nada de su capa de presentación.
   */
  authenticate: RequestHandler;
  authorize: (permission: string) => RequestHandler;
}

export function createSettingsRouter(deps: SettingsRouterDeps): Router {
  const router = Router();
  const controller = createSettingsController(deps);
  const read = [deps.authenticate, deps.authorize(SETTINGS_PERMISSION.read)];
  const manage = [deps.authenticate, deps.authorize(SETTINGS_PERMISSION.manage)];

  router.get("/settings", read, controller.list);
  router.patch("/settings/:key", manage, controller.update);
  router.delete("/settings/:key", manage, controller.reset);

  return router;
}
