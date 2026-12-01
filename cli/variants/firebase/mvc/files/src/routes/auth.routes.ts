import { type RequestHandler, Router } from "express";
import { createAuthController, type AuthControllerDeps } from "../controllers/auth.controller.ts";
import { verifyIdentityOnly } from "../middlewares/require-auth.ts";
import type { PermissionGuard } from "../middlewares/require-permission.ts";
import { createRateLimiter } from "../lib/http/rate-limit.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../lib/http/rate-limits.ts";
import { USERS_PERMISSION } from "../permissions/users.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  authenticate: RequestHandler;
  authorize: PermissionGuard;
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
    // El usuario local aún no existe: basta con que el token sea válido.
    router.post(
      "/auth/register",
      createRateLimiter(limits.register),
      verifyIdentityOnly({ verify: deps.auth.verifyToken }),
      controller.register,
    );
  }
  router.post(
    "/auth/users",
    createRateLimiter(limits.createUser),
    deps.authenticate,
    deps.authorize(USERS_PERMISSION.manage),
    controller.createUser,
  );
  router.get("/auth/me", deps.authenticate, controller.me);

  return router;
}
