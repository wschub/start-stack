import { describe, expect, it, vi } from "vitest";
import { firebaseWebConfig, parseEnv } from "@/server/env";

const valid = { API_URL: "http://localhost:3000", APP_ORIGIN: "http://localhost:3001" };
const secret = "s".repeat(43);

describe("parseEnv", () => {
  it("con lo mínimo: 0 saltos y sin secreto; vacío es no tenerlo", () => {
    expect(parseEnv({ ...valid, PROXY_SECRET: "", CLIENT_IP_HOPS: "" })).toMatchObject({
      CLIENT_IP_HOPS: 0,
      PROXY_SECRET: undefined,
    });
  });

  it("quita la barra final de API_URL y admite una ruta", () => {
    expect(parseEnv({ ...valid, API_URL: "https://example.com/api/" }).API_URL).toBe(
      "https://example.com/api",
    );
  });

  it.each([
    ["API_URL", { API_URL: undefined }],
    ["API_URL", { API_URL: "ftp://example.com" }],
    ["API_URL", { API_URL: "http://user:clave@example.com" }],
    ["APP_ORIGIN", { APP_ORIGIN: undefined }],
    ["APP_ORIGIN", { APP_ORIGIN: "https://example.com/" }],
    ["APP_ORIGIN", { APP_ORIGIN: "https://example.com/app" }],
    ["APP_ORIGIN", { APP_ORIGIN: "*" }],
    ["CLIENT_IP_HOPS", { CLIENT_IP_HOPS: "-1" }],
    ["CLIENT_IP_HOPS", { CLIENT_IP_HOPS: "1.5" }],
    ["PROXY_SECRET", { CLIENT_IP_HOPS: "1" }],
    ["PROXY_SECRET", { PROXY_SECRET: secret.slice(1) }],
  ])("rechaza %s con %j, sin enseñar el valor", (name, change) => {
    const source: Record<string, string | undefined> = { ...valid, ...change };
    expect(() => parseEnv(source)).toThrow(name);
    for (const value of Object.values(change)) {
      if (value && value.length > 5) expect(() => parseEnv(source)).not.toThrow(value);
    }
  });

  it("con saltos y secreto, vale", () => {
    expect(parseEnv({ ...valid, CLIENT_IP_HOPS: "2", PROXY_SECRET: secret }).CLIENT_IP_HOPS).toBe(
      2,
    );
  });

  it("el emulador solo se usa en desarrollo", () => {
    const env = parseEnv({
      ...valid,
      FIREBASE_WEB_API_KEY: "k",
      FIREBASE_WEB_AUTH_DOMAIN: "d",
      FIREBASE_WEB_PROJECT_ID: "p",
      FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    });
    vi.stubEnv("NODE_ENV", "production");
    expect(firebaseWebConfig(env)).not.toHaveProperty("emulator");
    vi.stubEnv("NODE_ENV", "development");
    expect(firebaseWebConfig(env)).toHaveProperty("emulator", "http://127.0.0.1:9099");
    vi.unstubAllEnvs();
    for (const host of ["http://127.0.0.1:9099", "a:1; script-src *", "a:1 b:2", "*:1"]) {
      expect(() => parseEnv({ ...valid, FIREBASE_AUTH_EMULATOR_HOST: host })).toThrow("host:port");
    }
  });

  it("dice qué falta de Firebase en vez de no arrancar", () => {
    expect(firebaseWebConfig(parseEnv({ ...valid, FIREBASE_WEB_API_KEY: "k" }))).toEqual({
      missing: ["FIREBASE_WEB_AUTH_DOMAIN", "FIREBASE_WEB_PROJECT_ID"],
    });
  });
});
