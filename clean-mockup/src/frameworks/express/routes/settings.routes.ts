import { type RequestHandler, Router } from "express";
import {
  createSettingsController,
  type SettingsControllerDeps,
} from "../../../interface-adapters/controllers/settings.controller.ts";
import { SETTINGS_PERMISSION } from "../../../use-cases/settings/permissions.ts";
import { adapt } from "../adapt.ts";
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

  router.get("/settings", read, adapt(controller.list));
  router.patch("/settings/:key", manage, adapt(controller.update));
  router.delete("/settings/:key", manage, adapt(controller.reset));

  return router;
}
