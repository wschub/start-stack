import { Router } from "express";
import { createRateLimiter } from "../../../../shared/http/rate-limit.ts";
import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import type { AccessTokenVerifier } from "../../application/ports/identity-provider.ts";
import { type AuthControllerDeps, createAuthController } from "../controllers/auth.controller.ts";
import { requireAuth, verifyIdentityOnly } from "../middlewares/require-auth.ts";
import { type AuthRateLimits, DEFAULT_AUTH_RATE_LIMITS } from "../rate-limits.ts";

export interface AuthRouterDeps extends AuthControllerDeps {
  accessTokens: AccessTokenVerifier;
  users: UserRepository;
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

  if (deps.publicRegistration) {
    // El usuario local aún no existe: basta con que el token sea válido.
    router.post(
      "/auth/register",
      createRateLimiter(limits.register),
      verifyIdentityOnly(deps),
      controller.register,
    );
  }
  router.get("/auth/me", authenticate, controller.me);
  router.patch("/auth/me", authenticate, controller.updateMe);

  return router;
}
