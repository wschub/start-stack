import { describe, expect, it } from "vitest";
import { loadEnv } from "../../../src/config/env.ts";

const base = {
  DATABASE_URL: "postgresql://clean:clean@127.0.0.1:1/none",
  FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
};
const ttl = (value: string) =>
  loadEnv({ ...base, SESSION_COOKIE_TTL_SECONDS: value }).SESSION_COOKIE_TTL_SECONDS;

describe("cookie de sesión", () => {
  it("nace desactivada y dura 5 días", () => {
    expect(loadEnv(base)).toMatchObject({
      SESSION_COOKIE_ENABLED: false,
      SESSION_COOKIE_TTL_SECONDS: 5 * 24 * 60 * 60,
    });
  });

  it("solo admite las duraciones de Firebase: de 5 minutos a 14 días", () => {
    expect([ttl("300"), ttl("1209600")]).toEqual([300, 1_209_600]);
    for (const value of ["299", "1209601", "5d", "300.5"]) {
      expect(() => ttl(value)).toThrow("SESSION_COOKIE_TTL_SECONDS");
    }
  });
});
