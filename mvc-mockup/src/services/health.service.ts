import type { ReadinessProbe } from "../lib/health/readiness-probe.ts";

export interface LivenessResult {
  status: "ok";
  uptime: number;
  timestamp: string;
}

export interface ReadinessResult {
  status: "ready" | "not_ready";
  checks: { name: string; status: "up" | "down" }[];
}

export function checkLiveness(
  now: () => Date = () => new Date(),
  uptime: () => number = () => process.uptime(),
): LivenessResult {
  return { status: "ok", uptime: uptime(), timestamp: now().toISOString() };
}

export async function checkReadiness(
  probes: readonly ReadinessProbe[],
  options: { timeoutMs?: number } = {},
): Promise<ReadinessResult> {
  const timeoutMs = options.timeoutMs ?? 2000;
  const checks = await Promise.all(
    probes.map(async (probe) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          probe.check(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
          }),
        ]);
        return { name: probe.name, status: "up" as const };
      } catch {
        return { name: probe.name, status: "down" as const };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return {
    status: checks.every((c) => c.status === "up") ? "ready" : "not_ready",
    checks,
  };
}
