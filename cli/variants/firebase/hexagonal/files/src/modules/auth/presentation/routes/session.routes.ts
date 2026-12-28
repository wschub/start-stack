import { type RequestHandler, Router } from "express";
import { csrfProtection } from "../../../../shared/http/csrf-protection.ts";
import { createRateLimiter, type RateLimitRule } from "../../../../shared/http/rate-limit.ts";
import {
  createSessionController,
  type SessionControllerDeps,
} from "../controllers/session.controller.ts";
import { DEFAULT_SESSION_RATE_LIMIT } from "../rate-limits.ts";

export interface SessionRouterDeps extends SessionControllerDeps {
  authenticate: RequestHandler;
  allowedOrigins: readonly string[];
  rateLimit?: RateLimitRule;
}

/** Rutas de la sesión con cookie. Solo se montan con SESSION_COOKIE_ENABLED=true. */
export function createSessionRouter(deps: SessionRouterDeps): Router {
  const router = Router();
  const controller = createSessionController(deps);
  const attempts = createRateLimiter(deps.rateLimit ?? DEFAULT_SESSION_RATE_LIMIT, {
    onlyFailures: true,
  });

  router.post("/auth/session", attempts, controller.create);
  // Sirve también con la cookie caducada: solo la borra.
  router.post(
    "/auth/logout",
    csrfProtection({ allowedOrigins: deps.allowedOrigins }),
    controller.end,
  );
  router.post("/auth/logout-all", deps.authenticate, controller.endAll);

  return router;
}
