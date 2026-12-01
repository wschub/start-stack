import { describe, expect, it } from "vitest";
import { renderProject } from "../../../src/generate.ts";
import { readTemplate, type Tree } from "../../../src/template.ts";
import { applyLayer, hashOf } from "../../../src/variants/layer.ts";
import { deriveLayer } from "../../../src/variants/derive.ts";

const NAME = "tienda-api";
const DB_PORT = 55499;
const options = {
  name: NAME,
  architecture: "hexagonal",
  docker: true,
  dbPort: DB_PORT,
  cliVersion: "9.9.9",
  jwtSecret: "s".repeat(64),
} as const;

const template = readTemplate("hexagonal");
const jwt = (): Tree => renderProject(template, options);
const text = (tree: Tree, path: string) => tree.get(path)?.toString("utf8") ?? "";

/** Un "proyecto generado con variante": el proyecto jwt con unos cuantos cambios a mano. */
function variantProject(): Tree {
  const tree = jwt();
  tree.set(
    "README.md",
    Buffer.from(
      `${text(tree, "README.md")}\nPara ${NAME} usa Firebase (base ${NAME.replaceAll("-", "_")}).\n`,
    ),
  );
  tree.set(
    "package.json",
    Buffer.from(
      text(tree, "package.json").replace(
        '"dependencies": {',
        '"dependencies": {\n    "firebase-admin": "^14.0.0",',
      ),
    ),
  );
  tree.set("src/modules/auth/application/ports/identity-provider.ts", Buffer.from("export {};\n"));
  tree.delete("src/modules/auth/application/use-cases/refresh-session.use-case.ts");
  return tree;
}

describe("deriveLayer", () => {
  const layer = deriveLayer({
    variantTree: variantProject(),
    architecture: "hexagonal",
    name: NAME,
    dbPort: DB_PORT,
    cliVersion: "9.9.9",
    template,
  });

  it("separa lo reemplazado, lo añadido y lo borrado", () => {
    expect(Object.keys(layer.manifest.replaced).sort()).toEqual(["README.md", "package.json"]);
    expect(layer.manifest.added).toEqual([
      "src/modules/auth/application/ports/identity-provider.ts",
    ]);
    expect(layer.manifest.deleted).toEqual([
      "src/modules/auth/application/use-cases/refresh-session.use-case.ts",
    ]);
  });

  it("guarda el hash de la maqueta como base de cada archivo reemplazado", () => {
    for (const [path, base] of Object.entries(layer.manifest.replaced)) {
      expect(base, path).toBe(hashOf(template.get(path) ?? Buffer.alloc(0)));
    }
  });

  it("guarda el contenido en forma de plantilla: con los nombres de la maqueta, no los del proyecto", () => {
    const readme = text(layer.files, "README.md");

    expect(readme).not.toContain(NAME);
    expect(readme).toContain("Para hex-mockup usa Firebase (base hex_mockup).");
  });

  it("no mete en package.json lo que solo cambió al generar (prepare, nombre)", () => {
    const pkg = text(layer.files, "package.json");

    expect(pkg).toContain('"name": "hex-mockup"');
    expect(pkg).toMatch(/"prepare": "cd \.\./);
    expect(pkg).toContain('"firebase-admin": "^14.0.0"');
  });

  it("ignora el .env generado", () => {
    expect(layer.manifest.added).not.toContain(".env");
    expect(Object.keys(layer.manifest.replaced)).not.toContain(".env");
  });

  it("aplicar la capa a la plantilla y generar da exactamente el proyecto del que se derivó", () => {
    const rebuilt = renderProject(applyLayer(template, layer), options);
    const original = variantProject();

    expect([...rebuilt.keys()].sort()).toEqual([...original.keys()].sort());
    for (const [path, content] of original) {
      expect(rebuilt.get(path)?.equals(content), path).toBe(true);
    }
  });

  it("falla si el proyecto del que se deriva no es de esa arquitectura o está vacío", () => {
    expect(() =>
      deriveLayer({
        variantTree: new Map(),
        architecture: "hexagonal",
        name: NAME,
        dbPort: DB_PORT,
        cliVersion: "9.9.9",
        template,
      }),
    ).toThrow(/package\.json/);
  });
});
