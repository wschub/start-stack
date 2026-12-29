import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, LIBRARY_STYLES } from "@/server/csp";

const production = { nonce: "abc123==", development: false };
const parse = (policy: string) =>
  Object.fromEntries(
    policy.split("; ").map((directive) => {
      const [name, ...values] = directive.split(" ");
      return [name, values];
    }),
  );
const installed = (path: string) =>
  readFileSync(join(import.meta.dirname, "../../node_modules", path), "utf8");
const sha = (text: string) => `sha256-${createHash("sha256").update(text).digest("base64")}`;

describe("CSP", () => {
  it("en producción es exactamente esta: un cambio debe pasar por aquí", () => {
    const { "style-src-attr": attributes, ...rest } = parse(contentSecurityPolicy(production));
    expect(rest).toEqual({
      "default-src": ["'none'"],
      "script-src": ["'nonce-abc123=='", "'strict-dynamic'"],
      "style-src": [
        "'self'",
        "'nonce-abc123=='",
        `'${sha("")}'`,
        ...Object.values(LIBRARY_STYLES).map((hash) => `'${hash}'`),
      ],
      "img-src": ["'self'", "data:"],
      "font-src": ["'self'"],
      "connect-src": ["'self'", "https://identitytoolkit.googleapis.com"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"],
    });
    expect(attributes).toHaveLength(5);
    expect(attributes?.[0]).toBe("'unsafe-hashes'");
    for (const hash of attributes?.slice(1) ?? []) expect(hash).toMatch(/^'sha256-[\w+/]{43}='$/);
  });

  it("en producción no hay `unsafe-inline`, `unsafe-eval` ni emulador, aunque se configure", () => {
    const policy = contentSecurityPolicy({ ...production, emulator: "http://127.0.0.1:9099" });
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|127\.0\.0\.1|\*/);
  });

  it("en desarrollo solo cambia lo que `next dev` y el emulador necesitan", () => {
    const own = parse(contentSecurityPolicy(production));
    const dev = parse(
      contentSecurityPolicy({
        ...production,
        development: true,
        emulator: "http://127.0.0.1:9099",
      }),
    );
    const changed = Object.keys(own).filter(
      (name) => JSON.stringify(own[name]) !== JSON.stringify(dev[name]),
    );
    expect(changed).toEqual(["script-src", "style-src", "style-src-attr", "connect-src"]);
    expect(dev["connect-src"]).toEqual([...(own["connect-src"] ?? []), "http://127.0.0.1:9099"]);
  });

  it("los estilos de las librerías son los de las versiones instaladas (si falla, copia el valor nuevo en csp.ts)", () => {
    const toasts = /^__insertCSS\((".*")\);?$/m.exec(installed("sonner/dist/index.mjs"))?.[1];
    const select = /__html: `(\[data-radix-select-viewport\][^`]*)`/.exec(
      installed("@radix-ui/react-select/dist/index.mjs"),
    )?.[1];
    expect(LIBRARY_STYLES).toEqual({
      sonner: sha(JSON.parse(toasts ?? '""') as string),
      "radix-select": sha(select ?? ""),
    });
  });
});
