import { Router } from "express";
import { createRateLimiter } from "../../../../shared/http/rate-limit.ts";
import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import type { AccessTokenVerifier } from "../../application/ports/identity-provider.ts";
import { type AuthControllerDeps, createAuthController } from "../controllers/auth.controller.ts";
import { requireRegistrationOpen } from "../middlewares/require-registration-open.ts";
import { requireAuth, type SessionAuth, verifyIdentityOnly } from "../middlewares/require-auth.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../rate-limits.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  accessTokens: AccessTokenVerifier;
  users: UserRepository;
  /** Con ella, el perfil admite también la cookie de sesión. El registro, solo el token. */
  session?: SessionAuth | undefined;
  rateLimits?: AuthRateLimits;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  const controller = createAuthController(deps);
  const limits = deps.rateLimits ?? DEFAULT_AUTH_RATE_LIMITS;
  const authenticate = requireAuth(deps);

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
    verifyIdentityOnly(deps),
    controller.register,
  );
  router.get("/auth/me", authenticate, controller.me);
  router.patch("/auth/me", authenticate, controller.updateMe);

  return router;
}
