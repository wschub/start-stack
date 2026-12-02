import { type RequestHandler, Router } from "express";
import { createAuthController, type AuthControllerDeps } from "../controllers/auth.controller.ts";
import { requireRegistrationOpen } from "../middlewares/require-registration-open.ts";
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

  // La ruta existe siempre; el ajuste `public_registration` decide en cada petición (404 si está cerrado).
  // La ruta existe siempre; el ajuste `public_registration` decide en cada petición (404 si está cerrado).
  // Después, el límite, y por último basta con que el token sea válido: el usuario local aún no existe.
  router.post(
    "/auth/register",
    requireRegistrationOpen(deps.registrationPolicy),
    createRateLimiter(limits.register),
    verifyIdentityOnly({ verify: deps.auth.verifyToken }),
    controller.register,
  );
  router.get("/auth/me", deps.authenticate, controller.me);
  router.patch("/auth/me", deps.authenticate, controller.updateMe);

  return router;
}
