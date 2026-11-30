import { Router } from "express";
import { liveness, readiness } from "../controllers/health.controller.ts";
import type { ReadinessProbe } from "../lib/health/readiness-probe.ts";

export function createHealthRouter(probes: readonly ReadinessProbe[] = []): Router {
  const router = Router();
  router.get("/health", liveness);
  router.get("/health/ready", readiness(probes));
  return router;
}
