import { describe, expect, it } from "vitest";
import { UserError } from "../../../src/errors.ts";
import { applyLayer, hashOf, type Layer } from "../../../src/variants/layer.ts";
import type { Tree } from "../../../src/template.ts";

const tree = (entries: Record<string, string>): Tree =>
  new Map(Object.entries(entries).map(([path, text]) => [path, Buffer.from(text)]));

const text = (result: Tree, path: string) => result.get(path)?.toString("utf8");

function layer(overrides: Partial<Layer> = {}): Layer {
  return {
    manifest: {
      variant: "firebase",
      architecture: "hexagonal",
      replaced: { "a.txt": hashOf(Buffer.from("old a")) },
      added: ["new.txt"],
      deleted: ["gone.txt"],
    },
    files: tree({ "a.txt": "new a", "new.txt": "brand new" }),
    ...overrides,
  };
}

const template = () => tree({ "a.txt": "old a", "gone.txt": "bye", "keep.txt": "same" });

describe("applyLayer", () => {
  it("sustituye lo reemplazado, añade lo nuevo y borra lo eliminado", () => {
    const result = applyLayer(template(), layer());

    expect(text(result, "a.txt")).toBe("new a");
    expect(text(result, "new.txt")).toBe("brand new");
    expect(result.has("gone.txt")).toBe(false);
    expect(text(result, "keep.txt")).toBe("same");
  });

  it("no modifica el árbol de entrada", () => {
    const input = template();

    applyLayer(input, layer());

    expect(text(input, "a.txt")).toBe("old a");
    expect(input.has("gone.txt")).toBe(true);
  });

  it("falla si un archivo reemplazado cambió en la maqueta (deriva) y explica cómo arreglarlo", () => {
    const drifted = template();
    drifted.set("a.txt", Buffer.from("la maqueta cambió"));

    const error = (() => {
      try {
        applyLayer(drifted, layer());
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toContain("a.txt");
    expect((error as UserError).message).toContain("firebase");
    expect((error as UserError).message).toMatch(/derive/i);
  });

  it("falla si falta un archivo reemplazado", () => {
    const input = template();
    input.delete("a.txt");

    expect(() => applyLayer(input, layer())).toThrow(/a\.txt/);
  });

  it("falla si falta un archivo que la capa borra", () => {
    const input = template();
    input.delete("gone.txt");

    expect(() => applyLayer(input, layer())).toThrow(/gone\.txt/);
  });

  it("falla si un archivo que la capa añade ya existe en la maqueta", () => {
    const input = template();
    input.set("new.txt", Buffer.from("ya estaba"));

    expect(() => applyLayer(input, layer())).toThrow(/new\.txt/);
  });

  it("falla si la capa no trae el contenido de un archivo que declara", () => {
    const broken = layer({ files: tree({ "a.txt": "new a" }) });

    expect(() => applyLayer(template(), broken)).toThrow(/new\.txt/);
  });

  it("lista todos los archivos con deriva, no solo el primero", () => {
    const two = layer({
      manifest: {
        variant: "firebase",
        architecture: "hexagonal",
        replaced: {
          "a.txt": hashOf(Buffer.from("old a")),
          "b.txt": hashOf(Buffer.from("old b")),
        },
        added: [],
        deleted: [],
      },
      files: tree({ "a.txt": "x", "b.txt": "y" }),
    });
    const input = tree({ "a.txt": "cambió", "b.txt": "cambió también" });

    expect(() => applyLayer(input, two)).toThrow(/a\.txt[\s\S]*b\.txt/);
  });
});
