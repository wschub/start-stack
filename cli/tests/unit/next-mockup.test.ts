import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(repo, path), "utf8");
const check = (root: string) =>
  spawnSync("node", [join(root, "tools/shared-front.mjs"), "--check"], { encoding: "utf8" });

describe("next-mockup en el repositorio", () => {
  let copy: string | undefined;
  afterEach(() => {
    if (copy) rmSync(copy, { recursive: true, force: true });
    copy = undefined;
  });

  it("lo que comparte con front-mockup es idéntico (si falla: node tools/shared-front.mjs)", () => {
    const { status, stdout, stderr } = check(repo);
    expect(stdout + stderr).not.toBe("");
    expect(status, stdout + stderr).toBe(0);
  });

  it("si una copia cambia, se nota y se dice cuál", () => {
    copy = mkdtempSync(join(tmpdir(), "shared-front-"));
    const { files, others } = JSON.parse(read("tools/shared-front.json")) as {
      files: string[];
      others: Record<string, string>;
    };
    const paths = [
      "tools/shared-front.mjs",
      "tools/shared-front.json",
      ...files.flatMap((file) => [`front-mockup/${file}`, `next-mockup/${file}`]),
      ...Object.entries(others).flat(),
    ];
    for (const path of paths) cpSync(join(repo, path), join(copy, path), { recursive: true });
    expect(check(copy).status).toBe(0);

    const changed = "next-mockup/src/components/ui/button.tsx";
    writeFileSync(join(copy, changed), "// otra cosa\n");
    const { status, stdout, stderr } = check(copy);

    expect(status).toBe(1);
    expect(stdout + stderr).toContain("src/components/ui/button.tsx");
  });

  it("los cuerpos que valida son los de la API, en las cuatro arquitecturas", () => {
    const schema = (path: string, name: string) => {
      const text = read(path);
      const start = text.indexOf(`const ${name} = `);
      expect(start, `${path}: ${name}`).toBeGreaterThan(-1);
      return text.slice(start, text.indexOf("\n\n", start));
    };
    const fields = (text: string) => text.match(/^ +\w+: z\..+,$/gm)?.map((line) => line.trim());
    const own = schema("next-mockup/src/server/api-bodies.ts", "registerBody");
    expect(fields(own)).toHaveLength(3);
    expect(own).toContain(".strict()");

    for (const path of [
      "hexagonal/files/src/modules/auth/presentation/schemas/auth.schemas.ts",
      "ddd/files/src/contexts/identity/presentation/schemas/auth.schemas.ts",
      "clean/files/src/interface-adapters/schemas/auth.schemas.ts",
      "mvc/files/src/schemas/auth.schemas.ts",
    ]) {
      const api = schema(`cli/variants/firebase/${path}`, "profileFields");
      expect(fields(api), path).toEqual(expect.arrayContaining(fields(own) ?? []));
    }
  });

  it("los cuerpos de usuarios y roles también", () => {
    const definition = (path: string, name: string) => {
      const text = read(path);
      const start = text.indexOf(`const ${name} = `);
      expect(start, `${path}: ${name}`).toBeGreaterThan(-1);
      const code = text.slice(start + `const ${name} = `.length);
      return code.slice(0, code.indexOf(";\n")).replace(/\s+/g, "");
    };
    const fields = (code: string) =>
      code.match(/\w+:z\.(?:[^,()]|\([^()]*(?:\([^()]*\)[^()]*)*\))+/g);
    const own = "next-mockup/src/server/api-bodies.ts";

    for (const [arch, user, role] of [
      ["hexagonal", "modules/users/presentation/schemas", "modules/auth/presentation/schemas"],
      ["ddd", "contexts/identity/presentation/schemas", "contexts/identity/presentation/schemas"],
      ["clean", "interface-adapters/schemas", "interface-adapters/schemas"],
      ["mvc", "schemas", "schemas"],
    ] as const) {
      const base = arch === "hexagonal" ? "hex" : arch;
      const users = `cli/variants/firebase/${arch}/files/src/${user}/user.schemas.ts`;
      const roles = `${base}-mockup/src/${role}/role.schemas.ts`;
      expect(definition(own, "userStatusBody"), arch).toBe(definition(users, "changeStatusSchema"));
      expect(definition(own, "userRolesBody"), arch).toBe(definition(roles, "assignRolesSchema"));
      for (const shared of ["name", "description", "permissions"]) {
        expect(definition(own, shared), `${arch}: ${shared}`).toBe(definition(roles, shared));
      }
      expect(definition(own, "createRoleBody"), arch).toBe(definition(roles, "createRoleSchema"));
      expect(definition(own, "updateRoleBody"), arch).toBe(definition(roles, "updateRoleSchema"));
      const auth = `cli/variants/firebase/${arch}/files/src/${role}/auth.schemas.ts`;
      for (const [mine, theirs, count, path] of [
        ["createUserBody", "createUserSchema", 4, users],
        ["updateUserBody", "updateProfileSchema", 2, users],
        ["updateMeBody", "updateMeSchema", 3, auth],
      ] as const) {
        const [body, api] = [definition(own, mine), definition(path, theirs)];
        expect(fields(body), mine).toHaveLength(count);
        expect(fields(api), `${arch}: ${theirs}`).toEqual(
          expect.arrayContaining(fields(body) ?? []),
        );
        expect(body.slice(body.indexOf("})")), mine).toBe(api.slice(api.indexOf("})")));
      }
    }
  });

  it("PATCH /auth/me solo admite los datos propios: ni correo, ni estado, ni roles, en las cuatro arquitecturas", () => {
    for (const [mockup, variant, path] of [
      ["hex", "hexagonal", "modules/auth/presentation/schemas"],
      ["ddd", "ddd", "contexts/identity/presentation/schemas"],
      ["clean", "clean", "interface-adapters/schemas"],
      ["mvc", "mvc", "schemas"],
    ] as const) {
      for (const base of [`${mockup}-mockup`, `cli/variants/firebase/${variant}/files`]) {
        const file = `${base}/src/${path}/auth.schemas.ts`;
        const text = read(file);
        const start = text.indexOf("export const updateMeSchema = z\n  .object({\n");
        expect(start, file).toBeGreaterThan(-1);
        const code = text.slice(start, text.indexOf(";\n", start));
        expect(
          [...code.matchAll(/^ {4}(\S+?):/gm)].map(([, field]) => field),
          file,
        ).toEqual(["firstName", "lastName", "countryDefault", "mobilePhone", "locale"]);
        // Estricto: un campo que no esté en la lista se rechaza.
        expect(code, file).toContain("\n  })\n  .strict()\n");
      }
    }
  });

  it("los ajustes que admite son los que la API puede declarar, en las cuatro arquitecturas", () => {
    const routes = read("next-mockup/src/server/api-routes.ts");
    const body = read("next-mockup/src/server/api-bodies.ts");
    expect(body).toContain("value: z.union([z.string(), z.number(), z.boolean(), z.null()])");
    for (const path of [
      "hex-mockup/src/shared/settings/setting.ts",
      "ddd-mockup/src/shared/settings/setting.ts",
      "clean-mockup/src/use-cases/settings/setting.ts",
      "mvc-mockup/src/lib/settings/setting.ts",
    ]) {
      const api = read(path);
      // La misma forma de clave, con un máximo de letras por delante.
      const key = /const KEY = \/\^(.+)\$\/;/.exec(api)?.[1];
      expect(key, path).toBeTruthy();
      expect(routes, path).toContain(`"{key}": /^(?=.{1,64}$)${key}$/`);
      // Todos los tipos caben en un texto, un número, un booleano o null.
      expect(api, path).toContain(
        'type SettingType = "boolean" | "string" | "number" | "enum" | "role";',
      );
    }
  });

  it("Dependabot la mira, con los mismos límites que front-mockup", () => {
    const entry = (directory: string) =>
      read(".github/dependabot.yml")
        .split(/^ {2}- package-ecosystem: /m)
        .find((block) => block.startsWith("npm\n") && block.includes(`directory: /${directory}\n`));

    expect(entry("next-mockup")).toBeDefined();
    expect(entry("next-mockup")?.replace("next-mockup", "front-mockup")).toBe(
      entry("front-mockup"),
    );
  });

  it("Dependabot vigila también su imagen", () => {
    expect(read(".github/dependabot.yml")).toContain(
      "  - package-ecosystem: docker\n    directory: /next-mockup\n",
    );
  });

  it("los hooks y los workflows la incluyen", () => {
    for (const path of [
      ".githooks/pre-commit",
      ".githooks/pre-push",
      ".github/workflows/cli-ci.yml",
      ".github/workflows/verify.yml",
    ]) {
      expect(read(path), path).toContain("next-mockup");
    }
    // El nombre exacto del check obligatorio: cambiarlo dejaría los PRs esperando uno que no llega.
    expect(read(".github/workflows/verify.yml")).toContain(
      "    name: next-mockup · calidad, pruebas y compilación\n",
    );
  });
});
