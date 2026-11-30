import { describe, expect, it } from "vitest";
import { CQRS } from "../../../src/patterns/cqrs.ts";
import { PATTERNS } from "../../../src/patterns/registry.ts";
import { checkPatterns, resolvePatterns } from "../../../src/patterns/rules.ts";
import { ARCHITECTURES } from "../../../src/registry.ts";

const monolith = (architecture: (typeof ARCHITECTURES)[number]) => ({
  architecture,
  type: "monolith" as const,
});

describe("cqrs: declaración", () => {
  it("requiere outbox y no admite MVC", () => {
    expect(CQRS.requires).toEqual(["outbox"]);
    expect(CQRS.supports).toEqual({
      architectures: ["hexagonal", "ddd", "clean"],
      types: ["monolith"],
    });
    expect(checkPatterns(["cqrs", "outbox"], monolith("mvc"))).toEqual([
      'The pattern "cqrs" is not available for mvc projects.',
    ]);
  });

  it("hexagonal lleva un aviso que no bloquea; DDD y Clean no tienen aviso", () => {
    expect(CQRS.advisories.hexagonal).toMatch(/excesivo/);
    expect(CQRS.advisories.ddd).toBeUndefined();
    expect(CQRS.advisories.clean).toBeUndefined();
    expect(checkPatterns(["cqrs", "outbox"], monolith("hexagonal"))).toEqual([]);
  });

  it("elegir cqrs trae el outbox que requiere, sin que se pida", () => {
    expect(resolvePatterns(["cqrs"], monolith("clean"), PATTERNS)).toEqual({
      ids: ["outbox", "cqrs"],
      added: ["outbox"],
    });
  });

  it("su explicación dice que el CQRS ligero ya viene en hexagonal, DDD y Clean", () => {
    expect(CQRS.summary).toMatch(/ya viene en hexagonal, DDD y Clean/);
  });
});

describe.each(["hexagonal", "clean", "ddd"] as const)(
  "cqrs: archivos y cambios en %s",
  (architecture) => {
    it("genera el modelo, el proyector, la ruta y la migración con backfill", () => {
      const { files, edits } = CQRS.render({
        architecture,
        migrations: [],
        now: new Date("2026-11-30T10:00:00Z"),
      });

      const paths = [...files.keys()];
      expect(
        paths.some(
          (path) =>
            path.endsWith("project-user-change.use-case.ts") ||
            path.endsWith("project-user-summary.ts"),
        ),
      ).toBe(true);
      expect(paths.some((path) => path.includes("user-summaries.routes.ts"))).toBe(true);
      expect(paths.some((path) => path.endsWith("add_user_summaries/migration.sql"))).toBe(true);
      expect(paths).toContain("docs/ADDING-A-READ-MODEL.md");
      const migration = files.get(paths.find((path) => path.endsWith("migration.sql")) ?? "") ?? "";
      expect(migration).toContain('CREATE TABLE "user_summaries"');
      expect(migration).toContain('INSERT INTO "user_summaries"');
      expect(edits.map((edit) => edit.marker)).toEqual(
        expect.arrayContaining([
          "models",
          "imports",
          "events-create",
          "events-update",
          "wiring",
          "read-routes",
        ]),
      );
    });

    it("las comprobaciones de doctor miran el proyector, el esquema, la suscripción y la ruta", () => {
      const checked = CQRS.checks(architecture).map((check) => check.message);
      expect(checked).toEqual(
        expect.arrayContaining([
          "the read-model projection is missing",
          "the UserSummary model is missing from prisma/schema.prisma",
          "src/composition.ts does not mount GET /users/summaries",
        ]),
      );
    });
  },
);
