import { describe, expect, it } from "vitest";
import { applyPatternsToTree } from "../../../src/patterns/tree.ts";
import { ARCHITECTURES } from "../../../src/registry.ts";
import { readTemplate, type Tree } from "../../../src/template.ts";
import { applyVariant, supportedArchitectures } from "../../../src/variants/layer.ts";

const NOW = new Date("2026-11-30T10:00:00Z");
const text = (tree: Tree, path: string) => tree.get(path)?.toString("utf8") ?? "";
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe.each(ARCHITECTURES)(
  "los patrones no dependen de cómo se identifica a los usuarios: %s",
  (architecture) => {
    const variants = [
      { auth: "jwt", build: () => readTemplate(architecture) },
      ...(supportedArchitectures("firebase", ARCHITECTURES).includes(architecture)
        ? [
            {
              auth: "firebase",
              build: () => applyVariant(readTemplate(architecture), "firebase", architecture),
            },
          ]
        : []),
    ];

    describe.each(variants)("$auth", ({ build }) => {
      it("outbox trae su propia importación del planificador, una sola vez", async () => {
        const tree = build();
        await applyPatternsToTree(tree, ["outbox"], architecture, NOW);
        const main = text(tree, "src/main.ts");

        expect(count(main, "scheduleEvery as scheduleOutboxWorker")).toBe(1);
        expect(main).toContain("scheduleOutboxWorker(");
      });

      it("las pruebas de cqrs usan el helper de identidad y no mencionan passwordHash", async () => {
        if (architecture === "mvc") return; // cqrs no aplica en MVC
        const tree = build();
        await applyPatternsToTree(tree, ["outbox", "cqrs"], architecture, NOW);
        const tests = [...tree.keys()].filter(
          (path) =>
            path.startsWith("tests/") && /user-summar|identity-events|composition-route/.test(path),
        );

        expect(tests.length).toBeGreaterThan(0);
        for (const path of tests)
          expect(text(tree, path), path).not.toMatch(/passwordHash|access:\$\{/);
      });
    });
  },
);
