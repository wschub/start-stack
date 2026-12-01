import { describe, expect, it } from "vitest";
import { applyPatternsToTree } from "../../../src/patterns/tree.ts";
import { ARCHITECTURES } from "../../../src/registry.ts";
import { readTemplate, type Tree } from "../../../src/template.ts";
import { applyVariant, supportedArchitectures } from "../../../src/variants/layer.ts";

const NOW = new Date("2026-11-30T10:00:00Z");
const text = (tree: Tree, path: string) => tree.get(path)?.toString("utf8") ?? "";
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe.each(supportedArchitectures("firebase", ARCHITECTURES))(
  "patrones sobre la variante firebase: %s",
  (architecture) => {
    const build = async (ids: ("outbox" | "cqrs")[], auth: "jwt" | "firebase" = "firebase") => {
      const base = readTemplate(architecture);
      const tree = auth === "firebase" ? applyVariant(base, "firebase", architecture) : base;
      await applyPatternsToTree(tree, ids, architecture, NOW, auth);
      return tree;
    };

    it("outbox: el worker usa scheduleEvery y main.ts lo importa una sola vez", async () => {
      const main = text(await build(["outbox"]), "src/main.ts");

      expect(main).toContain("scheduleEvery(");
      expect(count(main, 'import { scheduleEvery } from "./shared/scheduler.ts"')).toBe(1);
    });

    it("con jwt, outbox no duplica la importación que la plantilla ya trae", async () => {
      const main = text(await build(["outbox"], "jwt"), "src/main.ts");

      expect(count(main, 'import { scheduleEvery } from "./shared/scheduler.ts"')).toBe(1);
    });

    it("cqrs: las pruebas que trae el patrón no mencionan passwordHash ni publicId en el token", async () => {
      const tree = await build(["outbox", "cqrs"]);
      const offenders = [...tree.keys()]
        .filter(
          (path) =>
            path.startsWith("tests/") && /user-summar|identity-events|read-model/.test(path),
        )
        .filter((path) => /passwordHash|access:\$\{user\.publicId\}/.test(text(tree, path)));

      expect(offenders).toEqual([]);
    });

    it("cqrs: los usuarios de prueba se crean con uid único por correo", async () => {
      const tree = await build(["outbox", "cqrs"]);
      const acceptance = [...tree.keys()].find((path) =>
        path.endsWith("tests/acceptance/user-summaries.test.ts"),
      );

      expect(text(tree, acceptance ?? "")).toContain("firebaseUid: `uid-${email}`");
    });

    it("cqrs: la prueba de la app compuesta usa el proveedor en memoria, no el login", async () => {
      const tree = await build(["outbox", "cqrs"]);
      const path = [...tree.keys()].find((file) =>
        file.endsWith("composition-route-order.test.ts"),
      );
      const test = text(tree, path ?? "");

      expect(test).toContain("new FakeIdentityProvider()");
      expect(test).not.toMatch(/auth\/login|JWT_ACCESS_SECRET/);
      expect([...tree.keys()].some((file) => file.includes("_firebase"))).toBe(false);
    });

    it("con jwt, cqrs conserva su prueba de la app compuesta con login", async () => {
      const tree = await build(["outbox", "cqrs"], "jwt");
      const path = [...tree.keys()].find((file) =>
        file.endsWith("composition-route-order.test.ts"),
      );

      expect(text(tree, path ?? "")).toContain("/auth/login");
      expect([...tree.keys()].some((file) => file.includes("_firebase"))).toBe(false);
    });

    it("con jwt, cqrs conserva sus pruebas tal cual", async () => {
      const tree = await build(["outbox", "cqrs"], "jwt");
      const acceptance = [...tree.keys()].find((path) =>
        path.endsWith("tests/acceptance/user-summaries.test.ts"),
      );

      expect(text(tree, acceptance ?? "")).toContain('passwordHash: "x"');
    });
  },
);
