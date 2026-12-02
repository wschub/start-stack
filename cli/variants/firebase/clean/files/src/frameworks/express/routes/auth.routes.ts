import { type RequestHandler, Router } from "express";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../interface-adapters/controllers/auth.controller.ts";
import { adapt } from "../adapt.ts";
import { requireRegistrationOpen } from "../middlewares/require-registration-open.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../auth-rate-limits.ts";
import { verifyIdentityOnly } from "../middlewares/require-auth.ts";
import { createRateLimiter } from "../rate-limit.ts";
import type { UseCase } from "../../../use-cases/use-case.ts";
import type { VerifiedIdentity } from "../../../use-cases/auth/ports/identity-provider.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  /** Middleware que identifica al usuario (requireAuth ya configurado). */
  authenticate: RequestHandler;
  /** Verifica el ID token del registro (el usuario local aún no existe). */
  verifyIdentity: UseCase<string, VerifiedIdentity>;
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

  router.get("/auth/config", adapt(controller.config));

  // La ruta existe siempre; el ajuste `public_registration` decide en cada petición (404 si está cerrado).
  // La ruta existe siempre; el ajuste `public_registration` decide en cada petición (404 si está cerrado).
  // Después, el límite, y por último basta con que el token sea válido: el usuario local aún no existe.
  router.post(
    "/auth/register",
    requireRegistrationOpen(deps.registrationPolicy),
    createRateLimiter(limits.register),
    verifyIdentityOnly(deps),
    adapt(controller.register),
  );
  router.get("/auth/me", deps.authenticate, adapt(controller.me));
  router.patch("/auth/me", deps.authenticate, adapt(controller.updateMe));

  return router;
}
