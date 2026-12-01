import { type RequestHandler, Router } from "express";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../interface-adapters/controllers/auth.controller.ts";
import { USERS_PERMISSION } from "../../../use-cases/users/permissions.ts";
import { adapt } from "../adapt.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../auth-rate-limits.ts";
import { verifyIdentityOnly } from "../middlewares/require-auth.ts";
import type { PermissionGuard } from "../middlewares/require-permission.ts";
import { createRateLimiter } from "../rate-limit.ts";
import type { UseCase } from "../../../use-cases/use-case.ts";
import type { VerifiedIdentity } from "../../../use-cases/auth/ports/identity-provider.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  /** Middleware que identifica al usuario (requireAuth ya configurado). */
  authenticate: RequestHandler;
  authorize: PermissionGuard;
  /** Verifica el ID token del registro (el usuario local aún no existe). */
  verifyIdentity: UseCase<string, VerifiedIdentity>;
  publicRegistration: boolean;
  rateLimits?: AuthRateLimits;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  const controller = createAuthController(deps);
  const limits = deps.rateLimits ?? DEFAULT_AUTH_RATE_LIMITS;

  router.use("/auth", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  if (deps.publicRegistration) {
    router.post(
      "/auth/register",
      createRateLimiter(limits.register),
      verifyIdentityOnly(deps),
      adapt(controller.register),
    );
  }
  router.post(
    "/auth/users",
    createRateLimiter(limits.createUser),
    deps.authenticate,
    deps.authorize(USERS_PERMISSION.manage),
    adapt(controller.createUser),
  );
  router.get("/auth/me", deps.authenticate, adapt(controller.me));

  return router;
}
