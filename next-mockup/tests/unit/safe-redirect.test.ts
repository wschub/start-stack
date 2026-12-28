import { describe, expect, it } from "vitest";
import { safeRedirect } from "@/server/safe-redirect";

describe("safeRedirect", () => {
  it.each([
    "/",
    "/profile",
    "/users?page=2&q=ana",
    "/users?next=https://example.com",
    "/a/b#c",
    "/caf%C3%A9",
  ])("acepta la ruta interna %s", (path) => {
    expect(safeRedirect(path)).toBe(path);
  });

  it.each([
    "//evil.com",
    "///evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "\\/evil.com",
    "https://evil.com",
    "HTTPS://evil.com",
    "https:evil.com",
    "http:/evil.com",
    "javascript:alert(1)",
    "data:text/html,x",
    "evil.com",
    "@evil.com",
    "",
    " //evil.com",
    // Los navegadores quitan tabuladores y saltos de línea.
    "/\t/evil.com",
    "/\n/evil.com",
    "\t//evil.com",
    "/ /evil.com",
    "/\u0000/evil.com",
    // Codificadas, una y varias veces.
    "/%2Fevil.com",
    "/%2f%2fevil.com",
    "%2F%2Fevil.com",
    "/%5Cevil.com",
    "/%5cevil.com",
    "/%252Fevil.com",
    "/%25252fevil.com",
    "/%255Cevil.com",
    "/%09/evil.com",
    "/%0d%0aLocation:%20https://evil.com",
    // Empiezan por una sola barra y se normalizan a dos.
    "/.//evil.com",
    "/..//evil.com",
    "/a/..//evil.com",
    "/%2e//evil.com",
    // Internas, pero sin sentido como destino.
    "/login",
    "/login?from=/x",
    "/x/../login",
    "/api/auth/logout",
    `/${"a".repeat(3000)}`,
  ])("rechaza %j", (path) => {
    expect(safeRedirect(path)).toBe("/");
  });

  it("rechaza lo que no es un texto (un parámetro repetido llega como lista)", () => {
    for (const value of [undefined, null, ["/profile", "//evil.com"], 1]) {
      expect(safeRedirect(value)).toBe("/");
    }
  });

  it("lo que acepta nunca sale de la web, visto como lo ve el navegador", () => {
    const pieces = [
      "/",
      "\\",
      ".",
      "..",
      "%2f",
      "%5c",
      "%2e",
      "\t",
      "evil.com",
      "a",
      "?",
      "#",
      "@",
      ":",
    ];
    const origin = "https://app.example.com";
    let accepted = 0;
    for (const a of pieces)
      for (const b of pieces)
        for (const c of pieces)
          for (const d of pieces) {
            const result = safeRedirect(`/${a}${b}${c}${d}`);
            if (result !== "/") accepted += 1;
            expect(new URL(result, origin).origin).toBe(origin);
            expect(result).toMatch(/^\/(?![/\\])/);
          }
    expect(accepted).toBeGreaterThan(100);
  });
});
