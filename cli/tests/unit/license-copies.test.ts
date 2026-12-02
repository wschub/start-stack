import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("LICENSE de los paquetes de npm", () => {
  // npm solo empaqueta el LICENSE que está dentro de la carpeta del paquete, no el de la raíz.
  it.each(["cli", "create-start-stack"])(
    "%s/LICENSE es idéntico al LICENSE de la raíz (cópialo desde la raíz)",
    (folder) => {
      expect(read(`${folder}/LICENSE`)).toBe(read("LICENSE"));
    },
  );
});
