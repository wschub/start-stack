import { type RequestHandler, Router } from "express";
import {
  createSessionController,
  type SessionControllerDeps,
} from "../../../interface-adapters/controllers/session.controller.ts";
import { adapt } from "../adapt.ts";
import { DEFAULT_SESSION_RATE_LIMIT } from "../auth-rate-limits.ts";
import { csrfProtection } from "../csrf-protection.ts";
import { createRateLimiter, type RateLimitRule } from "../rate-limit.ts";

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

  router.post("/auth/session", attempts, adapt(controller.create));
  // Sirve también con la cookie caducada: solo la borra.
  router.post(
    "/auth/logout",
    csrfProtection({ allowedOrigins: deps.allowedOrigins }),
    adapt(controller.end),
  );
  router.post("/auth/logout-all", deps.authenticate, adapt(controller.endAll));

  return router;
}
