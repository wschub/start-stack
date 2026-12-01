import { Router } from "express";
import { createAuthController, type AuthControllerDeps } from "../controllers/auth.controller.ts";
import { requireAuth } from "../middlewares/require-auth.ts";
import { createRateLimiter } from "../lib/http/rate-limit.ts";
import {
  accountKey,
  type AuthRateLimits,
  DEFAULT_AUTH_RATE_LIMITS,
} from "../lib/http/rate-limits.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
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
    router.post("/auth/register", createRateLimiter(limits.register), controller.register);
  }
  router.post(
    "/auth/login",
    createRateLimiter(limits.login, { onlyFailures: true }),
    createRateLimiter(limits.loginPerAccount, { onlyFailures: true, key: accountKey }),
    controller.login,
  );
  router.get(
    "/auth/me",
    requireAuth({ authenticate: deps.auth.authenticateAccessToken }),
    controller.me,
  );
  router.patch(
    "/auth/me",
    requireAuth({ authenticate: deps.auth.authenticateAccessToken }),
    controller.updateMe,
  );

  return router;
}
