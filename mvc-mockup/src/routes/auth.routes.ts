import { Router } from "express";
import { createAuthController, type AuthControllerDeps } from "../controllers/auth.controller.ts";
import { requireAuth } from "../middlewares/require-auth.ts";
import { requireRegistrationOpen } from "../middlewares/require-registration-open.ts";
import { createRateLimiter } from "../lib/http/rate-limit.ts";
import {
  accountKey,
  type AuthRateLimits,
  DEFAULT_AUTH_RATE_LIMITS,
} from "../lib/http/rate-limits.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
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
    controller.register,
  );
  router.post(
    "/auth/login",
    createRateLimiter(limits.login, { onlyFailures: true }),
    createRateLimiter(limits.loginPerAccount, { onlyFailures: true, key: accountKey }),
    controller.login,
  );
  router.get("/auth/config", controller.config);
  // Quien debe cambiar su contraseña solo puede ver su perfil y cambiarla (ver requireAuth).
  const allowPending = requireAuth(
    { authenticate: deps.auth.authenticateAccessToken },
    { allowPasswordChangePending: true },
  );
  router.get("/auth/me", allowPending, controller.me);
  router.patch(
    "/auth/me",
    requireAuth({ authenticate: deps.auth.authenticateAccessToken }),
    controller.updateMe,
  );
  router.post(
    "/auth/password/change",
    allowPending,
    createRateLimiter(limits.changePassword, { onlyFailures: true }),
    controller.changePassword,
  );

  return router;
}
