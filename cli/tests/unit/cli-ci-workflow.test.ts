import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

const workflow = read("../../../.github/workflows/cli-ci.yml");
const dockerTests = read("../e2e/docker-generated.test.ts");

describe("workflow cli CI del repositorio", () => {
  // Un check obligatorio de un workflow filtrado por rutas se queda pendiente en los PR que no las tocan.
  it("corre en todos los PR: filtra dentro (trabajo changes), no en el disparador", () => {
    expect(workflow).not.toMatch(/^\s+paths(-ignore)?:/m);
    expect(workflow).toMatch(/^ {2}changes:$/m);
  });

  // vitest termina en verde si `-t` no coincide con ninguna prueba: el nombre tiene que existir.
  it("el trabajo de Docker filtra por una prueba que existe", () => {
    const filter = /docker-generated\.test\.ts -t "([^"]+)"/.exec(workflow)?.[1];

    expect(filter).toBeDefined();
    expect(dockerTests).toContain(`it("${filter}"`);
  });
});
