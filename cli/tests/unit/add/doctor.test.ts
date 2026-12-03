import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MARKERS } from "../../../src/add/markers.ts";
import { renderClean } from "../../../src/add/render-clean.ts";
import { renderDdd } from "../../../src/add/render-ddd.ts";
import { renderHexagonal } from "../../../src/add/render-hexagonal.ts";
import { buildSpec } from "../../../src/add/spec.ts";
import { main } from "../../../src/cli.ts";
import { diagnose } from "../../../src/doctor.ts";
import { ARCHITECTURES } from "../../../src/registry.ts";
import { firebaseChecks } from "../../../src/variants/firebase.ts";
import { supportedArchitectures } from "../../../src/variants/layer.ts";
import { dependencies, FakeUi } from "../helpers.ts";

let cwd: string;
let project: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "start-stack-doctor-"));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

async function createWithModule(architecture: string): Promise<void> {
  await main(
    ["create", "shop", "-y", "--architecture", architecture, "--no-git", "--no-install"],
    dependencies({ cwd }),
  );
  project = join(cwd, "shop");
  await main(["add", "module", "products"], dependencies({ cwd: project }));
}

describe("los marcadores que declara doctor son los que usan los renderizadores", () => {
  it.each([
    ["hexagonal", renderHexagonal],
    ["ddd", renderDdd],
    ["clean", renderClean],
  ] as const)("%s", (architecture, render) => {
    const used = render(buildSpec({ module: "shop", fields: [] })).edits.map(
      (edit) => `${edit.path}#${edit.marker}`,
    );
    const declared = MARKERS[architecture].map((site) => `${site.path}#${site.marker}`);

    expect(new Set(used)).toEqual(new Set(declared));
  });
});

describe.each(ARCHITECTURES)("doctor en %s", (architecture) => {
  it("un proyecto recién generado, con un módulo añadido, solo avisa de la migración pendiente", async () => {
    await createWithModule(architecture);

    const findings = diagnose(project);

    expect(findings.filter((finding) => finding.level === "error")).toEqual([]);
    expect(findings.map((finding) => finding.message)).toEqual([
      expect.stringContaining('no migration creates the table "products"'),
    ]);
  });

  it("detecta un marcador borrado", async () => {
    await createWithModule(architecture);
    const path = join(project, "src/composition.ts");
    writeFileSync(path, readFileSync(path, "utf8").replace("// start-stack:routers", ""));

    const messages = diagnose(project).map((finding) => finding.message);

    expect(messages).toContain(
      'src/composition.ts: the marker "// start-stack:routers" is missing.',
    );
  });

  it("detecta un módulo del manifiesto sin carpeta y una carpeta sin manifiesto", async () => {
    await createWithModule(architecture);
    const manifestPath = join(project, ".scaffold.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const list = architecture === "ddd" ? "contexts" : "modules";
    manifest.apps[0][list] = manifest.apps[0][list].filter((name: string) => name !== "products");
    manifest.apps[0][list].push("ghost");
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const findings = diagnose(project);

    expect(findings.some((f) => f.level === "error" && f.message.includes('"ghost"'))).toBe(true);
    expect(
      findings.some((f) => f.level === "warning" && f.message.includes("/products is not listed")),
    ).toBe(true);
  });

  it("detecta un módulo sin modelo de Prisma", async () => {
    await createWithModule(architecture);
    const path = join(project, "prisma/schema.prisma");
    writeFileSync(path, readFileSync(path, "utf8").replace('@@map("products")', ""));

    const messages = diagnose(project).map((finding) => finding.message);

    expect(
      messages.some((message) => message.includes('table "products"') && message.includes("model")),
    ).toBe(true);
  });

  it("el comando devuelve 0 sin problemas y 1 con errores", async () => {
    await createWithModule(architecture);
    const ok = await main(["doctor"], dependencies({ cwd: project }));
    rmSync(join(project, "src"), { recursive: true });
    const ui = new FakeUi();
    const bad = await main(["doctor"], dependencies({ cwd: project, ui }));

    expect(ok).toBe(0);
    expect(bad).toBe(1);
    expect(ui.has("error:")).toBe(true);
  });
});

describe.each(ARCHITECTURES)("doctor valida el manifiesto de patrones en %s", (architecture) => {
  const manifestPath = () => join(project, ".scaffold.json");
  const editManifest = (change: (manifest: Record<string, unknown>) => void) => {
    const manifest = JSON.parse(readFileSync(manifestPath(), "utf8")) as Record<string, unknown>;
    change(manifest);
    writeFileSync(manifestPath(), `${JSON.stringify(manifest, null, 2)}\n`);
  };

  beforeEach(async () => {
    await main(
      [
        "create",
        "shop",
        "-y",
        "--architecture",
        architecture,
        "--pattern",
        "outbox",
        "--no-git",
        "--no-install",
      ],
      dependencies({ cwd }),
    );
    project = join(cwd, "shop");
  });

  it("un proyecto con outbox válido no tiene nada que decir", () => {
    expect(diagnose(project)).toEqual([]);
  });

  it("outbox en un proyecto de microservicios es un error", () => {
    editManifest((manifest) => (manifest["type"] = "microservices"));

    expect(diagnose(project)).toEqual([
      expect.objectContaining({
        level: "error",
        message: 'The pattern "outbox" is not available for microservices projects.',
      }),
    ]);
  });

  it("un tipo de proyecto desconocido se señala antes que nada", () => {
    editManifest((manifest) => (manifest["type"] = "serverless"));

    expect(diagnose(project)).toEqual([
      expect.objectContaining({ level: "error", message: expect.stringContaining("serverless") }),
    ]);
  });

  it("un patrón desconocido sigue siendo solo un aviso", () => {
    editManifest((manifest) => (manifest["patterns"] = ["outbox", "saga"]));

    expect(diagnose(project)).toEqual([
      expect.objectContaining({ level: "warning", message: expect.stringContaining('"saga"') }),
    ]);
  });
});

describe.each(supportedArchitectures("firebase", ARCHITECTURES))(
  "doctor en un proyecto firebase: %s",
  (architecture) => {
    async function createFirebase(): Promise<void> {
      await main(
        [
          "create",
          "shop",
          "-y",
          "--auth",
          "firebase",
          "--architecture",
          architecture,
          "--no-git",
          "--no-install",
        ],
        dependencies({ cwd }),
      );
      project = join(cwd, "shop");
      // Con credenciales configuradas: lo que se revisa aquí es el código, no el aviso de .env vacío.
      const env = join(project, ".env");
      writeFileSync(
        env,
        readFileSync(env, "utf8").replace(
          /^FIREBASE_USE_DEFAULT_CREDENTIALS=.*$/m,
          "FIREBASE_USE_DEFAULT_CREDENTIALS=true",
        ),
      );
    }

    const messages = () => diagnose(project).map((finding) => finding.message);

    it("un proyecto recién generado y con credenciales no tiene problemas ni avisos", async () => {
      await createFirebase();

      expect(diagnose(project)).toEqual([]);
    });

    it("avisa si falta el adaptador de Firebase", async () => {
      await createFirebase();
      rmSync(
        join(
          project,
          firebaseChecks(architecture).find((check) => check.message.includes("adapter is missing"))
            ?.path ?? "",
        ),
      );

      expect(messages()).toEqual([expect.stringContaining("Firebase adapter")]);
    });

    it("avisa si la composición ya no conecta Firebase", async () => {
      await createFirebase();
      const path = join(project, "src/composition.ts");
      writeFileSync(
        path,
        readFileSync(path, "utf8").replaceAll("FirebaseIdentityProvider", "Otro"),
      );

      expect(messages().join("\n")).toContain("src/composition.ts");
    });

    it("avisa si falta firebase-admin en package.json o las variables en .env.example", async () => {
      await createFirebase();
      const pkg = join(project, "package.json");
      writeFileSync(pkg, readFileSync(pkg, "utf8").replace('"firebase-admin"', '"otra-cosa"'));
      const example = join(project, ".env.example");
      writeFileSync(example, readFileSync(example, "utf8").replace("FIREBASE_PROJECT_ID", "X"));

      const found = messages().join("\n");

      expect(found).toContain("firebase-admin");
      expect(found).toContain("FIREBASE_* variables are not documented");
    });

    it("un proyecto jwt no se revisa con las reglas de Firebase", async () => {
      await createWithModule(architecture);

      expect(messages().join("\n")).not.toMatch(/firebase/i);
    });

    it("add module sobre un proyecto firebase deja solo el aviso de la migración", async () => {
      await createFirebase();
      await main(["add", "module", "products"], dependencies({ cwd: project }));

      expect(messages()).toEqual([
        expect.stringContaining('no migration creates the table "products"'),
      ]);
    });
  },
);
