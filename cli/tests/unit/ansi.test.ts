import { describe, expect, it } from "vitest";
import { stripAnsi } from "../e2e/ansi.ts";

describe("stripAnsi", () => {
  it("deja la línea de vitest a punto para /Tests\\s+\\d+ passed/", () => {
    const colored =
      "\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m496 passed\u001b[39m\u001b[22m\u001b[90m (496)\u001b[39m";
    expect(stripAnsi(colored)).toBe("      Tests  496 passed (496)");
    expect(stripAnsi(colored)).toMatch(/Tests\s+\d+ passed/);
  });

  it("quita movimiento de cursor, borrado de línea y enlaces OSC", () => {
    expect(stripAnsi("\u001b[2K\u001b[1Aok\u001b[0m")).toBe("ok");
    expect(stripAnsi("\u001b]8;;https://x.dev\u0007enlace\u001b]8;;\u0007")).toBe("enlace");
  });

  it("no toca el texto sin secuencias", () => {
    expect(stripAnsi("✓ built in 1.2s [ok]")).toBe("✓ built in 1.2s [ok]");
  });
});
