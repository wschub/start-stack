import { type RequestHandler, Router } from "express";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../interface-adapters/controllers/auth.controller.ts";
import { adapt } from "../adapt.ts";
import { accountKey, type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../auth-rate-limits.ts";
import { requireRegistrationOpen } from "../middlewares/require-registration-open.ts";
import { createRateLimiter } from "../rate-limit.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  /** Middleware que identifica al usuario (requireAuth ya configurado). */
  authenticate: RequestHandler;
  /** El mismo, pero deja pasar a quien debe cambiar su contraseña (solo `GET /auth/me` y el cambio). */
  authenticateAllowingPasswordChange: RequestHandler;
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

  // La ruta existe siempre; el ajuste `public_registration` decide en cada petición (404 si está cerrado).
  router.post(
    "/auth/register",
    requireRegistrationOpen(deps.registrationPolicy),
    createRateLimiter(limits.register),
    adapt(controller.register),
  );
  router.post(
    "/auth/login",
    createRateLimiter(limits.login, { onlyFailures: true }),
    createRateLimiter(limits.loginPerAccount, { onlyFailures: true, key: accountKey }),
    adapt(controller.login),
  );
  router.get("/auth/config", adapt(controller.config));
  // Quien debe cambiar su contraseña solo puede ver su perfil y cambiarla (ver requireAuth).
  router.get("/auth/me", deps.authenticateAllowingPasswordChange, adapt(controller.me));
  router.patch("/auth/me", deps.authenticate, adapt(controller.updateMe));
  router.post(
    "/auth/password/change",
    deps.authenticateAllowingPasswordChange,
    createRateLimiter(limits.changePassword, { onlyFailures: true }),
    adapt(controller.changePassword),
  );

  return router;
}
