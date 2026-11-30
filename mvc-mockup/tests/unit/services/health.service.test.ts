import { describe, expect, it } from "vitest";
import { checkLiveness, checkReadiness } from "../../../src/services/health.service.ts";

describe("health", () => {
  it("la vida responde ok con el instante dado", () => {
    expect(
      checkLiveness(
        () => new Date("2026-11-29T10:00:00Z"),
        () => 12,
      ),
    ).toEqual({
      status: "ok",
      uptime: 12,
      timestamp: "2026-11-29T10:00:00.000Z",
    });
  });

  it("lista de dependencias: si una cae, no está lista", async () => {
    const up = { name: "db", check: async () => undefined };
    const down = { name: "cache", check: async () => Promise.reject(new Error("refused")) };
    expect(await checkReadiness([up])).toEqual({
      status: "ready",
      checks: [{ name: "db", status: "up" }],
    });
    expect((await checkReadiness([up, down])).status).toBe("not_ready");
  });

  it("una dependencia que no responde a tiempo cuenta como caída", async () => {
    const slow = { name: "slow", check: () => new Promise<void>(() => undefined) };
    expect(await checkReadiness([slow], { timeoutMs: 10 })).toEqual({
      status: "not_ready",
      checks: [{ name: "slow", status: "down" }],
    });
  });
});
