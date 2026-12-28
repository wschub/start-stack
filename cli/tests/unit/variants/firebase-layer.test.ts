import { describe, expect, it } from "vitest";
import { renderProject } from "../../../src/generate.ts";
import { ARCHITECTURES } from "../../../src/registry.ts";
import { readTemplate, type Tree } from "../../../src/template.ts";
import {
  applyLayer,
  applyVariant,
  readLayer,
  supportedArchitectures,
} from "../../../src/variants/layer.ts";

const withLayer = supportedArchitectures("firebase", ARCHITECTURES);

const text = (tree: Tree, path: string): string => tree.get(path)?.toString("utf8") ?? "";

const render = (architecture: (typeof ARCHITECTURES)[number], docker: boolean) =>
  renderProject(applyVariant(readTemplate(architecture), "firebase", architecture), {
    name: "shop-api",
    architecture,
    docker,
    dbPort: 55440,
    cliVersion: "1.2.3",
    jwtSecret: "s".repeat(64),
  });

describe("capas firebase", () => {
  it("hay al menos una arquitectura con capa", () => {
    expect(withLayer.length).toBeGreaterThan(0);
  });

  it.each(ARCHITECTURES.filter((architecture) => !withLayer.includes(architecture)))(
    "%s todavía no tiene capa y lo dice claro",
    (architecture) => {
      expect(() => applyVariant(readTemplate(architecture), "firebase", architecture)).toThrow(
        `The firebase variant is not available for "${architecture}" yet.`,
      );
    },
  );

  describe.each(withLayer)("%s", (architecture) => {
    // Prueba de deriva: si alguien cambia la maqueta sin volver a derivar la capa, esto falla y
    // nombra los archivos afectados.
    it("sigue siendo aplicable a su maqueta (prueba de deriva)", () => {
      const layer = readLayer("firebase", architecture);
      if (!layer) throw new Error("layer missing");

      expect(() => applyLayer(readTemplate(architecture), layer)).not.toThrow();
    });

    it("declara todo lo que guarda: cada reemplazado y añadido tiene contenido, y nada sobra", () => {
      const layer = readLayer("firebase", architecture);
      if (!layer) throw new Error("layer missing");
      const declared = [...Object.keys(layer.manifest.replaced), ...layer.manifest.added].sort();

      expect([...layer.files.keys()].sort()).toEqual(declared);
    });

    it.each([true, false])("genera un proyecto sin rastro de la maqueta (docker: %s)", (docker) => {
      const leftovers: string[] = [];
      for (const [path, content] of render(architecture, docker)) {
        if (path === "package-lock.json" || content.includes(0)) continue;
        for (const token of ["-mockup", "_mockup"]) {
          if (content.toString("utf8").includes(token)) leftovers.push(`${path}: ${token}`);
        }
      }

      expect(leftovers).toEqual([]);
    });

    it("la variante no lleva nada de JWT, refresh ni recuperación de contraseña; la cookie de sesión nace apagada", () => {
      const tree = render(architecture, true);
      const pkg = JSON.parse(text(tree, "package.json")) as {
        dependencies: Record<string, string>;
      };

      expect(pkg.dependencies["firebase-admin"]).toBeDefined();
      for (const dependency of ["jose", "@node-rs/argon2", "cookie-parser"]) {
        expect(pkg.dependencies[dependency], dependency).toBeUndefined();
      }
      const leftovers = [...tree.keys()].filter((path) =>
        /refresh-token|password-reset|argon2|jose|refresh-cookie/i.test(path),
      );
      expect(leftovers).toEqual([]);
      for (const name of ["JWT_", "COOKIE_SAME_SITE", "PASSWORD_RESET"]) {
        expect(text(tree, ".env.example")).not.toContain(name);
      }
      expect(text(tree, ".env.example")).toMatch(/^SESSION_COOKIE_ENABLED=false$/m);
      // La defensa CSRF de esa cookie es la misma de JWT, no una copia que pueda quedarse atrás.
      const csrf = [...tree.keys()].filter((path) => path.endsWith("/csrf-protection.ts"));
      expect(csrf).toHaveLength(1);
      expect(text(tree, csrf[0]!)).toBe(text(readTemplate(architecture), csrf[0]!));
    });

    it("Fase 5: sin mustChangePassword, passwordChangedAt ni rutas de contraseña; con /auth/config y userCount", () => {
      const tree = render(architecture, true);
      const files = [...tree.entries()].filter(([path]) => /^(src|prisma|tests)\//.test(path));

      // La columna no existe y el usuario público no la lleva (en el contrato es opcional: ausente = false).
      for (const [path, content] of files) {
        if (!/\.(ts|prisma|sql)$/.test(path)) continue;
        // En las pruebas se admite nombrar las rutas que NO existen; en el código y el esquema, nada.
        const forbidden = path.startsWith("tests/")
          ? /mustChangePassword|passwordChangedAt|PASSWORD_CHANGE_REQUIRED|PASSWORD_CHANGED/
          : /mustChangePassword|passwordChangedAt|PASSWORD_CHANGE_REQUIRED|PASSWORD_CHANGED|password\/change|ChangePassword/;
        expect(content.toString("utf8"), path).not.toMatch(forbidden);
      }
      expect(text(tree, "prisma/schema.prisma")).not.toMatch(/mustChange|passwordChanged/i);
      expect([...tree.keys()].filter((path) => /change-password|password-change/.test(path))).toEqual(
        [],
      );
      expect([...tree.keys()].filter((path) => /add_password_change_tracking/.test(path))).toEqual(
        [],
      );
      // /auth/config: Firebase gestiona la contraseña, así que ni recuperar ni cambiar.
      const sources = files.map(([, content]) => content.toString("utf8")).join("\n");
      expect(sources).toMatch(/authProvider: "firebase"/);
      expect(sources).toMatch(/passwordReset: false/);
      expect(sources).toMatch(/passwordChange: false/);
      // userCount llega a todos los roles, igual que en jwt.
      expect(sources).toMatch(/userCount/);
      expect(sources).toMatch(/countUsers/);
    });

    it("Fase 6: hereda los ajustes (app_settings, /settings, permisos, guard de registro por petición y failSafe)", () => {
      const tree = render(architecture, true);
      const all = [...tree.entries()]
        .filter(([path]) => /^(src|prisma)\//.test(path))
        .map(([path, content]) => [path, content.toString("utf8")] as const);
      const source = all.map(([, content]) => content).join("\n");
      const file = (pattern: RegExp) => all.find(([path]) => pattern.test(path))?.[1] ?? "";

      // La tabla y la migración existen, sin columnas de contraseña.
      expect(text(tree, "prisma/schema.prisma")).toMatch(/model AppSetting[\s\S]*@@map\("app_settings"\)/);
      expect([...tree.keys()].some((path) => /create_app_settings\/migration\.sql$/.test(path))).toBe(true);
      // API de ajustes y sus permisos.
      expect(source).toMatch(/"\/settings\/:key"/);
      expect(source).toMatch(/settings:read/);
      expect(source).toMatch(/settings:manage/);
      // El registro con token se comprueba por petición, antes del limitador y de la verificación del token.
      const routes = file(/auth\.routes\.ts$/);
      expect(routes).toMatch(
        /"\/auth\/register",\s*requireRegistrationOpen\([^)]*\),\s*createRateLimiter\([^)]*\),\s*verifyIdentityOnly/,
      );
      expect(routes.match(/"\/auth\/register"/g)).toHaveLength(1);
      // El ajuste nace cerrado y su failSafe también; la variable de entorno es solo el valor inicial.
      const settings = file(/(auth-settings|auth\/settings|application\/settings)\.ts$/);
      expect(settings).toMatch(/default: false,[\s\S]*failSafe: false/);
      expect(text(tree, ".env.example")).toMatch(/^PUBLIC_REGISTRATION=false$/m);
      expect(text(tree, ".env.example")).toMatch(/^SETTINGS_CACHE_TTL_SECONDS=5$/m);
      expect(text(tree, "src/config/env.ts")).toMatch(/PUBLIC_REGISTRATION: optionalBooleanFlag\(\)/);
      // /auth/config sigue diciendo firebase y sin contraseñas, pero el registro lo lee del ajuste.
      expect(source).toMatch(/passwordReset: false/);
      expect(source).toMatch(/publicRegistration: await [\w.]*isOpen\(\)/);
    });

    it("el .env.example lleva las variables de Firebase vacías y el .env generado no lleva secretos", () => {
      const tree = render(architecture, true);

      for (const name of ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"]) {
        expect(text(tree, ".env.example")).toMatch(new RegExp(`^${name}=$`, "m"));
        expect(text(tree, ".env")).toMatch(new RegExp(`^${name}=$`, "m"));
      }
      expect(text(tree, ".env")).not.toContain("s".repeat(20));
    });

    it("el manifiesto declara la estrategia firebase con rbac y custom claims", () => {
      const manifest = JSON.parse(text(render(architecture, true), ".scaffold.json")) as {
        cliVersion: string;
        apps: { auth: Record<string, unknown> }[];
      };

      expect(manifest.cliVersion).toBe("1.2.3");
      expect(manifest.apps[0]?.auth).toMatchObject({
        strategy: "firebase",
        rbac: true,
        customClaims: ["userId", "roles"],
      });
    });

    it("la migración no crea tablas de refresh ni de recuperación y users no tiene contraseña", () => {
      const migrations = [...render(architecture, true)]
        .filter(([path]) => path.startsWith("prisma/migrations/") && path.endsWith(".sql"))
        .map(([, content]) => content.toString("utf8"))
        .join("\n");

      expect(migrations).not.toMatch(/refresh_tokens|password_resets|passwordHash/);
      expect(migrations).toContain('"firebaseUid" TEXT NOT NULL');
      expect(migrations).toContain('"authProvider" TEXT NOT NULL');
      expect(migrations).toContain('CREATE UNIQUE INDEX "users_firebaseUid_key"');
    });

    it("con --no-docker no quedan rastros de Docker y la capa sigue aplicando", () => {
      const tree = render(architecture, false);

      expect(tree.has("Dockerfile")).toBe(false);
      expect(text(tree, "README.md")).not.toContain("## Docker");
      for (const readme of ["README.md", "README.en.md"]) {
        expect(text(tree, readme)).not.toContain("docker compose --profile app");
      }
      expect(text(tree, ".github/workflows/ci.yml")).not.toContain("docker");
    });
  });
});
