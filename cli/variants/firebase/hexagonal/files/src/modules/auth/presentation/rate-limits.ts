import type { RateLimitRule } from "../../../shared/http/rate-limit.ts";

export interface AuthRateLimits {
  register: RateLimitRule;
  /** Alta de usuarios por un administrador. */
}

const minutes = (count: number) => count * 60_000;

export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimits = {
  register: { windowMs: minutes(60), max: 10 },
};
