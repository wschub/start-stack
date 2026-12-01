import { describe, expect, it } from "vitest";
import { assertCnRerouted, rerouteCn, themeAliasProblems } from "../../scripts/shadcn-lib.ts";

describe("reencaminado de cn en ui:update", () => {
  it("cambia el import del paquete cn por @/lib/utils y cuenta los cambios", () => {
    const { text, count } = rerouteCn('import { cn } from "cn"\nimport { x } from "y"\n');

    expect(text).toBe('import { cn } from "@/lib/utils"\nimport { x } from "y"\n');
    expect(count).toBe(1);
  });

  it("un archivo sin el patrón queda igual", () => {
    expect(rerouteCn("const a = 1")).toEqual({ text: "const a = 1", count: 0 });
  });

  it("si en todo lo copiado no aparece el patrón, falla con un mensaje claro", () => {
    expect(() => assertCnRerouted(0)).toThrow(/from "cn"/);
    expect(() => assertCnRerouted(3)).not.toThrow();
  });
});

describe("alias de next-themes (ui:check)", () => {
  const files: Record<string, string> = {
    "src/components/ui/sonner.tsx": 'import { useTheme } from "next-themes";',
    "vite.config.ts": 'alias: { "next-themes": "./src/lib/theme/next-themes.tsx" }',
    "tsconfig.json": '{ "paths": { "next-themes": ["./src/lib/theme/next-themes.tsx"] } }',
  };
  const read =
    (overrides: Record<string, string> = {}) =>
    (path: string) =>
      overrides[path] ?? files[path] ?? "";

  it("sin problemas cuando sonner.tsx lo importa y el alias existe", () => {
    expect(themeAliasProblems(read())).toEqual([]);
  });

  it("falla si sonner.tsx deja de importar next-themes", () => {
    const problems = themeAliasProblems(
      read({ "src/components/ui/sonner.tsx": 'import { useTheme } from "@/lib/theme";' }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/sonner\.tsx ya no importa/);
  });

  it("falla si desaparece el alias de vite o de tsconfig", () => {
    expect(themeAliasProblems(read({ "vite.config.ts": "export default {}" }))).toEqual([
      "vite.config.ts ya no define el alias «next-themes».",
    ]);
    expect(themeAliasProblems(read({ "tsconfig.json": "{}" }))).toEqual([
      "tsconfig.json ya no define la ruta «next-themes».",
    ]);
  });

  it("el proyecto real cumple lo que vigila", async () => {
    const { readProjectFile } = await import("../../scripts/shadcn-lib.ts");
    expect(themeAliasProblems(readProjectFile)).toEqual([]);
  });
});
