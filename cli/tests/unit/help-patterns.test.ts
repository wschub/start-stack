import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP } from "../../src/cli.ts";
import { PATTERN_IDS } from "../../src/patterns/pattern.ts";
import { PATTERNS } from "../../src/patterns/registry.ts";
import { ARCHITECTURES } from "../../src/registry.ts";

/** La ayuda tiene que avisar de las combinaciones que `--pattern` rechaza, según lo que declara cada patrón. */
const lineOf = (id: string) => HELP.split("\n").find((line) => line.trim().split(" ")[0] === id);

describe("la ayuda describe cada patrón", () => {
  it.each(PATTERN_IDS)("%s: lo que requiere y las arquitecturas donde no está", (id) => {
    const { requires, supports } = PATTERNS[id];
    const missing = ARCHITECTURES.filter((a) => !supports.architectures.includes(a));
    const line = lineOf(id);

    expect(line).toBeDefined();
    for (const required of requires) expect(line).toContain(`requires ${required}`);
    for (const architecture of missing)
      expect(line).toMatch(new RegExp(`not available with .*\\b${architecture}\\b`));
    if (missing.length === 0) expect(line).not.toContain("not available");
  });

  it("dice que cqrs no está disponible con mvc, y que outbox sí", () => {
    expect(lineOf("cqrs")?.trim()).toBe("cqrs (requires outbox; not available with mvc)");
    expect(lineOf("outbox")?.trim()).toBe("outbox");
  });

  it("el README del CLI lo dice junto a la opción", () => {
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    const option = readme.split("\n").find((line) => line.includes("--pattern <outbox|cqrs>"));

    expect(option).toContain("not available with mvc");
  });
});
