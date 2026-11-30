import { describe, expect, it } from "vitest";
import { UserError } from "../../src/errors.ts";
import { PATTERNS } from "../../src/patterns/registry.ts";
import {
  advisoriesFor,
  checkPatterns,
  patternOptions,
  resolvePatterns,
} from "../../src/patterns/rules.ts";
import { ARCHITECTURES } from "../../src/registry.ts";
import { fakePattern, registryOf } from "./helpers.ts";

/** Patrón de mentira para probar las reglas sin depender de los reales. */
const registry = registryOf;
const fake = fakePattern;

const clean = { architecture: "clean", type: "monolith" } as const;

describe("soporte real de outbox", () => {
  it("declara las cuatro arquitecturas y el monolito", () => {
    expect(PATTERNS.outbox.supports).toEqual({
      architectures: ["hexagonal", "ddd", "clean", "mvc"],
      types: ["monolith"],
    });
    expect(PATTERNS.outbox.advisories).toEqual({});
  });
});

describe("supports: arquitectura y tipo", () => {
  it("rechaza una arquitectura que el patrón no soporta, con el motivo", () => {
    const only = fake("a", {
      supports: { architectures: ["hexagonal"], types: ["monolith"] },
    });

    expect(checkPatterns(["a"], clean, registry(only))).toEqual([
      'The pattern "a" is not available for clean projects.',
    ]);
    expect(
      checkPatterns(["a"], { architecture: "hexagonal", type: "monolith" }, registry(only)),
    ).toEqual([]);
  });

  it("rechaza un tipo de proyecto que el patrón no soporta", () => {
    const monolithOnly = fake("a");

    expect(
      checkPatterns(
        ["a"],
        { architecture: "clean", type: "microservices" },
        registry(monolithOnly),
      ),
    ).toEqual(['The pattern "a" is not available for microservices projects.']);
  });

  it("outbox no se admite en microservicios", () => {
    expect(checkPatterns(["outbox"], { architecture: "ddd", type: "microservices" })).toEqual([
      'The pattern "outbox" is not available for microservices projects.',
    ]);
  });

  it("sin problemas devuelve una lista vacía", () => {
    expect(checkPatterns(["outbox"], clean)).toEqual([]);
    expect(checkPatterns([], clean)).toEqual([]);
  });
});

describe("conflicts", () => {
  it("se detecta aunque solo lo declare uno de los dos", () => {
    const a = fake("a", { conflicts: ["b"] });
    const b = fake("b");
    const reg = registry(a, b);

    expect(checkPatterns(["a", "b"], clean, reg)).toEqual([
      'The patterns "a" and "b" cannot be combined.',
    ]);
    expect(checkPatterns(["b", "a"], clean, reg)).toEqual([
      'The patterns "a" and "b" cannot be combined.',
    ]);
    expect(checkPatterns(["a"], clean, reg)).toEqual([]);
  });

  it("si los dos se declaran mutuamente, se avisa una sola vez", () => {
    const reg = registry(fake("a", { conflicts: ["b"] }), fake("b", { conflicts: ["a"] }));

    expect(checkPatterns(["a", "b"], clean, reg)).toHaveLength(2);
  });

  it("resolver también se niega", () => {
    const reg = registry(fake("a", { conflicts: ["b"] }), fake("b"));

    expect(() => resolvePatterns(["a", "b"], clean, reg)).toThrow(UserError);
  });
});

describe("requires", () => {
  const reg = registry(fake("a"), fake("c", { requires: ["a"] }));

  it("sin el requerido, check lo señala", () => {
    expect(checkPatterns(["c"], clean, reg)).toEqual(['The pattern "c" requires "a".']);
    expect(checkPatterns(["a", "c"], clean, reg)).toEqual([]);
  });

  it("resolver añade el requerido, lo anota y lo deja antes", () => {
    expect(resolvePatterns(["c"], clean, reg)).toEqual({ ids: ["a", "c"], added: ["a"] });
    expect(resolvePatterns(["c", "a"], clean, reg)).toEqual({ ids: ["a", "c"], added: [] });
  });

  it("si el requerido no está disponible para el destino, resolver falla", () => {
    const hexOnly = registry(
      fake("a", { supports: { architectures: ["hexagonal"], types: ["monolith"] } }),
      fake("c", { requires: ["a"] }),
    );

    expect(() => resolvePatterns(["c"], clean, hexOnly)).toThrow(
      'The pattern "a" is not available for clean projects.',
    );
  });

  it("con requisitos circulares termina y no se cuelga", () => {
    const loop = registry(fake("a", { requires: ["b"] }), fake("b", { requires: ["a"] }));

    const result = resolvePatterns(["a"], clean, loop);

    expect([...result.ids].sort()).toEqual(["a", "b"]);
    expect(result.added).toEqual(["b"]);
  });
});

describe("unknown y repetidos", () => {
  it("un patrón desconocido se nombra y se listan los válidos", () => {
    expect(checkPatterns(["nope"], clean, registry(fake("outbox")))).toEqual([
      'Unknown pattern "nope". Valid patterns: outbox.',
    ]);
  });

  it("un patrón repetido se señala", () => {
    expect(checkPatterns(["outbox", "outbox"], clean)).toContain(
      "A pattern was given more than once.",
    );
  });

  it("resolver lanza un UserError con todos los problemas", () => {
    expect(() => resolvePatterns(["nope", "nope"], clean)).toThrow(UserError);
    expect(() => resolvePatterns(["nope"], clean)).toThrow('Unknown pattern "nope"');
  });
});

describe("advisories", () => {
  it("solo se muestra el aviso de la arquitectura elegida, sin bloquear", () => {
    const warned = fake("a", { advisories: { hexagonal: "suele ser excesivo" } });
    const reg = registry(warned);

    expect(advisoriesFor(["a"], { architecture: "hexagonal", type: "monolith" }, reg)).toEqual([
      "a: suele ser excesivo",
    ]);
    expect(advisoriesFor(["a"], clean, reg)).toEqual([]);
    expect(checkPatterns(["a"], { architecture: "hexagonal", type: "monolith" }, reg)).toEqual([]);
  });
});

describe("patternOptions (asistente)", () => {
  it("desactiva la opción no soportada y explica por qué", () => {
    const options = patternOptions(
      clean,
      registry(
        fake("a", {
          supports: { architectures: ["hexagonal"], types: ["monolith"] },
        }),
        fake("b"),
      ),
    );

    expect(options.find((option) => option.value === "a")).toMatchObject({
      disabled: true,
      hint: "not available with Clean Architecture",
    });
    expect(options.find((option) => option.value === "b")).toMatchObject({
      disabled: false,
      hint: "b summary",
    });
  });

  it("outbox aparece activa en cada arquitectura", () => {
    for (const architecture of ARCHITECTURES) {
      const [outbox] = patternOptions({ architecture, type: "monolith" });
      expect(outbox).toMatchObject({ value: "outbox", disabled: false });
    }
  });
});
