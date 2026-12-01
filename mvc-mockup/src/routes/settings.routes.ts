import { type RequestHandler, Router } from "express";
import { SETTINGS_PERMISSION } from "../permissions/settings.ts";
import {
  createSettingsController,
  type SettingsControllerDeps,
} from "../controllers/settings.controller.ts";
import type { PermissionGuard } from "../middlewares/require-permission.ts";

export interface SettingsRouterDeps extends SettingsControllerDeps {
  /** Middleware que identifica al usuario (requireAuth ya configurado). */
  authenticate: RequestHandler;
  authorize: PermissionGuard;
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
