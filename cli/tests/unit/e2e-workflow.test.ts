import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * La e2e del repositorio se reparte en una matriz que nombra los archivos uno a uno: un archivo nuevo que no
 * se añada a ella dejaría de ejecutarse sin que nada se ponga en rojo.
 */
const workflow = readFileSync(
  new URL("../../../.github/workflows/e2e.yml", import.meta.url),
  "utf8",
);

describe("workflow e2e del repositorio", () => {
  it("la matriz ejecuta cada archivo de tests/e2e exactamente una vez", () => {
    const files = readdirSync(new URL("../e2e", import.meta.url))
      .filter((file) => file.endsWith(".test.ts"))
      .map((file) => `tests/e2e/${file}`)
      .sort();
    const listed = (workflow.match(/tests\/e2e\/[\w-]+\.test\.ts/g) ?? []).sort();

    expect(listed).toEqual(files);
  });
});
