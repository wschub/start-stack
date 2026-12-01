import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ALLOWED_LICENSES, ROOT, drift, readLock } from "../../scripts/shadcn-lib.ts";

const lock = readLock();

describe("shadcn/ui copiado (shadcn.lock.json)", () => {
  it("fija una versión exacta del CLI de shadcn", () => {
    expect(lock.shadcn).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("ningún archivo copiado se editó a mano, falta o sobra (drift)", () => {
    // Si falla: «npm run ui:update» los restaura; si el cambio es intencionado, vuelve a generar el lock.
    expect(drift(lock)).toEqual({ changed: [], added: [], missing: [] });
  });

  it("cada componente pedido existe en src/components/ui", () => {
    for (const name of lock.components) {
      expect(existsSync(join(ROOT, "src/components/ui", `${name}.tsx`)), name).toBe(true);
    }
  });

  it("la licencia de shadcn/ui es una de las permitidas", () => {
    expect(ALLOWED_LICENSES).toContain(lock.license);
  });

  it("todas las dependencias de ejecución tienen una licencia permitida", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    const bad: string[] = [];
    for (const name of Object.keys(pkg.dependencies)) {
      const meta = JSON.parse(
        readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8"),
      ) as { license?: string };
      if (!(ALLOWED_LICENSES as readonly string[]).includes(meta.license ?? "")) {
        bad.push(`${name}: ${meta.license}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
