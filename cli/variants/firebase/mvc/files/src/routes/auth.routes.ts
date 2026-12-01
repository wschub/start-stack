import { type RequestHandler, Router } from "express";
import { createAuthController, type AuthControllerDeps } from "../controllers/auth.controller.ts";
import { verifyIdentityOnly } from "../middlewares/require-auth.ts";
import { createRateLimiter } from "../lib/http/rate-limit.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../lib/http/rate-limits.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  authenticate: RequestHandler;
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

  router.get("/auth/config", controller.config);

  if (deps.publicRegistration) {
    // El usuario local aún no existe: basta con que el token sea válido.
    router.post(
      "/auth/register",
      createRateLimiter(limits.register),
      verifyIdentityOnly({ verify: deps.auth.verifyToken }),
      controller.register,
    );
  }
  router.get("/auth/me", deps.authenticate, controller.me);
  router.patch("/auth/me", deps.authenticate, controller.updateMe);

  return router;
}
