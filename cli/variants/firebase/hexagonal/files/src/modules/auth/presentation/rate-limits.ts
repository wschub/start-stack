import type { RateLimitRule } from "../../../shared/http/rate-limit.ts";

export interface AuthRateLimits {
  register: RateLimitRule;
  /** Alta de usuarios por un administrador. */
}

const minutes = (count: number) => count * 60_000;

export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimits = {
  register: { windowMs: minutes(60), max: 10 },
};

/** Intentos fallidos de abrir una sesión con cookie, por IP. */
export const DEFAULT_SESSION_RATE_LIMIT: RateLimitRule = { windowMs: minutes(15), max: 30 };
