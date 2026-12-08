import { describe, expect, it } from "vitest";
import { readFrontendTemplate, renderFrontend } from "../../../src/frontend.ts";
import type { Tree } from "../../../src/template.ts";
import { deriveFrontendLayer } from "../../../src/variants/derive.ts";
import { applyFrontendVariant, applyLayer } from "../../../src/variants/layer.ts";

const tree = (files: Record<string, string>): Tree =>
  new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)]));
const text = (files: Tree, path: string) => files.get(path)?.toString("utf8") ?? "";

const mockup = tree({
  "package.json": '{\n  "name": "front-mockup",\n  "scripts": { "prepare": "cd .. && x" }\n}\n',
  "package-lock.json": '{ "name": "front-mockup", "integrity": "sha-front-mockup-xyz" }\n',
  "README.md": "# front-mockup\n",
  "src/provider.ts": "jwt\n",
  "src/sobra.ts": "se borra\n",
  ".env.example": "API=1\n",
  ".husky/pre-commit": "cd front-mockup\nnpm run lint\n",
  ".husky/pre-push": "cd front-mockup\nnpm run build\n",
});

function derive(change: (project: Tree) => void) {
  const project = renderFrontend(mockup, { name: "shop-web", mockup: "front-mockup" });
  change(project);
  return deriveFrontendLayer({
    variantTree: project,
    frontend: "react-vite",
    name: "shop-web",
    template: mockup,
  });
}

describe("capa de una variante sobre el frontend", () => {
  const layer = derive((project) => {
    project.set(
      "package.json",
      Buffer.from(text(project, "package.json").replace("{\n", '{\n  "dependencies": {},\n')),
    );
    project.set("src/provider.ts", Buffer.from("firebase de shop-web\n"));
    project.set("src/nuevo.ts", Buffer.from("nuevo\n"));
    project.delete("src/sobra.ts");
  });

  it("guarda lo cambiado, lo nuevo y lo borrado, nada más", () => {
    expect(layer.manifest).toMatchObject({
      variant: "firebase",
      frontend: "react-vite",
      added: ["src/nuevo.ts"],
      deleted: ["src/sobra.ts"],
    });
    expect(Object.keys(layer.manifest.replaced)).toEqual(["package.json", "src/provider.ts"]);
  });

  it("devuelve a la forma de la maqueta el nombre y el prepare del proyecto de prueba", () => {
    expect(text(layer.files, "package.json")).toContain('"name": "front-mockup"');
    expect(text(layer.files, "package.json")).toContain('"prepare": "cd .. && x"');
    expect(text(layer.files, "src/provider.ts")).toBe("firebase de front-mockup\n");
  });

  it("si la maqueta cambia por debajo, se niega y dice qué capa es", () => {
    const changed = new Map(mockup).set("src/provider.ts", Buffer.from("otra cosa\n"));

    expect(() => applyLayer(changed, layer)).toThrow(/front-react-vite[\s\S]*src\/provider\.ts/);
  });
});

// Si falla tras tocar front-mockup, la capa hay que derivarla de nuevo (docs/es/mantenimiento.md).
describe("la capa firebase del frontend real", () => {
  const template = readFrontendTemplate("react-vite");
  const firebase = () => applyFrontendVariant(template, "firebase", "react-vite");

  it("se aplica a la maqueta actual y elige el adaptador de Firebase", () => {
    const files = firebase();

    expect(text(files, "src/features/auth/create-auth-provider.ts")).toContain(
      "createFirebaseAuthProvider",
    );
    expect(JSON.parse(text(files, "package.json")).dependencies.firebase).toBeDefined();
    for (const name of ["API_KEY", "AUTH_DOMAIN", "PROJECT_ID"]) {
      expect(text(files, ".env.example")).toContain(`VITE_FIREBASE_${name}=\n`);
    }
  });

  it("no reemplaza ninguna pantalla", () => {
    const files = firebase();

    for (const [path, content] of template) {
      if (/\/(pages|components)\//.test(path)) expect(files.get(path), path).toBe(content);
    }
  });

  it("un proyecto jwt no instala Firebase", () => {
    expect(text(template, "package.json")).not.toContain("firebase");
  });
});
