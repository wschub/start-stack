import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("API_URL", "http://localhost:3000");
  vi.stubEnv("APP_ORIGIN", "https://app.example.com");
});

const visit = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(new URL(path, "http://evil.com"), { headers }));

describe("proxy", () => {
  it("sin cookie lleva a la entrada, en la dirección configurada y no en la de Host", () => {
    const response = visit("/profile?a=1&_rsc=abc", { host: "evil.com" });

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://app.example.com/login?from=%2Fprofile%3Fa%3D1",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("una página que nadie declaró pública es privada", () => {
    for (const path of ["/", "/lo-que-sea", "/login2", "/login/x", "/register/x", "/users"]) {
      expect(visit(path).headers.get("location")).toMatch(/^https:\/\/app\.example\.com\/login/);
    }
  });

  it("con cookie deja pasar, y /login siempre: no hay bucle con una caducada", () => {
    expect(visit("/profile", { cookie: "__session=x" }).headers.has("location")).toBe(false);
    expect(visit("/login").headers.has("location")).toBe(false);
    expect(visit("/login", { cookie: "__session=x" }).headers.has("location")).toBe(false);
  });

  it("registrarse y recuperar la contraseña no piden sesión", () => {
    for (const path of ["/register", "/forgot-password"]) {
      expect(visit(path).headers.has("location")).toBe(false);
    }
  });

  it("solo se salta /api, lo interno de Next.js y el icono", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/", "/profile", "/apiario", "/api"]) expect(path).toMatch(matcher);
    for (const path of ["/api/auth/session", "/_next/static/x.js"])
      expect(path).not.toMatch(matcher);
  });
});
