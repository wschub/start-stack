import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARCHITECTURES } from "../../src/registry.ts";
import { readTemplate } from "../../src/template.ts";
import { applyVariant } from "../../src/variants/layer.ts";

/** Nombres con los que se suele guardar el JSON de una cuenta de servicio. */
const KEY_FILES = [
  "mi-proyecto-firebase-adminsdk-ab1cd-0123456789.json",
  "service-account.json",
  "service-account-prod.json",
  "serviceAccountKey.json",
  "prod-serviceAccount.json",
];

describe.each(ARCHITECTURES)("el JSON de una cuenta de servicio, plantilla %s", (architecture) => {
  const templates = {
    jwt: () => readTemplate(architecture),
    firebase: () => applyVariant(readTemplate(architecture), "firebase", architecture),
  };

  describe.each(["jwt", "firebase"] as const)("con %s", (auth) => {
    let repository: string;

    beforeAll(() => {
      repository = mkdtempSync(join(tmpdir(), "secret-files-"));
      execFileSync("git", ["init", "-q"], { cwd: repository });
      writeFileSync(join(repository, ".gitignore"), templates[auth]().get(".gitignore") ?? "");
    });

    afterAll(() => rmSync(repository, { recursive: true, force: true }));

    const ignored = (path: string): boolean =>
      spawnSync("git", ["-c", "core.excludesFile=", "check-ignore", "-q", "--no-index", path], {
        cwd: repository,
      }).status === 0;

    it.each(KEY_FILES)("git ignora %s, en la raíz y en una subcarpeta", (file) => {
      expect([ignored(file), ignored(`config/${file}`)]).toEqual([true, true]);
    });

    it("git no ignora otros JSON del proyecto", () => {
      expect([ignored("package.json"), ignored(".scaffold.json")]).toEqual([false, false]);
    });

    it("tampoco entra en la imagen Docker, a ninguna profundidad", () => {
      const lines = String(templates[auth]().get(".dockerignore")).split("\n");

      // En .dockerignore un patrón sin `**/` solo mira la raíz del contexto.
      for (const pattern of [
        "**/*firebase-adminsdk*.json",
        "**/service-account*.json",
        "**/*serviceAccount*.json",
      ]) {
        expect(lines).toContain(pattern);
      }
    });
  });
});
