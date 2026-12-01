import { describe, expect, it } from "vitest";
import { assertCnRerouted, rerouteCn } from "../../scripts/shadcn-lib.ts";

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
