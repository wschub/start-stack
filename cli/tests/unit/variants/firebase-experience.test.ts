import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../../src/cli.ts";
import { dependencies, FakeRunner, FakeUi } from "../helpers.ts";

const VARIABLES = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];

const WEB_VARIABLES = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
];

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "start-stack-firebase-"));
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

async function create(...flags: string[]): Promise<FakeUi> {
  const ui = new FakeUi();
  const code = await main(
    ["create", "shop", "-y", "--no-install", "--no-database", "--no-git", ...flags],
    dependencies({ cwd, ui, runner: new FakeRunner() }),
  );
  expect(code, ui.lines.join("\n")).toBe(0);
  return ui;
}

const nextSteps = (ui: FakeUi): string =>
  ui.lines.find((line) => line.startsWith("note:Next steps:")) ?? "";

describe("create --auth firebase: siguientes pasos", () => {
  it("pide rellenar las tres variables en .env antes de crear el superadministrador", async () => {
    const steps = nextSteps(await create("--auth", "firebase"));

    for (const name of VARIABLES) expect(steps).toContain(name);
    expect(steps).toContain(".env");
    expect(steps).toContain("FIREBASE_USE_DEFAULT_CREDENTIALS=true");
    expect(steps).toContain("Set up Firebase");
    expect(steps.indexOf("FIREBASE_PROJECT_ID")).toBeLessThan(steps.indexOf("npm run admin:create"));
    expect(steps.indexOf("FIREBASE_PROJECT_ID")).toBeLessThan(steps.indexOf("npm run dev"));
  });

  it("con frontend dice qué va en cada .env y dónde está la guía", async () => {
    const steps = nextSteps(await create("--auth", "firebase", "--frontend", "react-vite"));

    expect(steps).toContain("backend/.env");
    expect(steps).toContain("frontend/.env");
    for (const name of [...VARIABLES, ...WEB_VARIABLES]) expect(steps).toContain(name);
    expect(steps).toContain("backend/README.en.md");
    expect(steps.indexOf("frontend/.env")).toBeLessThan(steps.indexOf("npm run admin:create"));
  });

  it("sin frontend no nombra las variables de la web", async () => {
    expect(nextSteps(await create("--auth", "firebase"))).not.toContain("VITE_");
  });

  it("con jwt no habla de Firebase", async () => {
    expect(nextSteps(await create())).not.toContain("FIREBASE");
  });
});

describe("doctor en un proyecto firebase: las variables de .env", () => {
  const project = () => join(cwd, "shop");
  const envFile = () => join(project(), ".env");

  function setEnv(values: Record<string, string>) {
    let text = readFileSync(envFile(), "utf8");
    for (const [name, value] of Object.entries(values)) {
      text = text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);
    }
    writeFileSync(envFile(), text);
  }

  async function doctor() {
    const ui = new FakeUi();
    const code = await main(["doctor"], dependencies({ cwd: project(), ui }));
    const warnings = ui.lines.filter((line) => line.startsWith("warn:"));
    return { code, ui, warnings: warnings.join("\n"), count: warnings.length };
  }

  beforeEach(async () => {
    await create("--auth", "firebase");
  });

  it("recién creado avisa de las tres vacías, sin que sea un error", async () => {
    const { code, warnings, count } = await doctor();

    expect(code).toBe(0);
    expect(count).toBe(1);
    for (const name of VARIABLES) expect(warnings).toContain(name);
    expect(warnings).toContain(".env");
    expect(warnings).toContain("FIREBASE_USE_DEFAULT_CREDENTIALS=true");
  });

  it('nombra solo las que faltan ("" cuenta como vacía) y no imprime ningún valor', async () => {
    setEnv({ FIREBASE_PROJECT_ID: "proyecto-reservado", FIREBASE_CLIENT_EMAIL: '""' });

    const { ui, warnings } = await doctor();

    expect(warnings).toContain("FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY");
    expect(warnings).not.toContain("FIREBASE_PROJECT_ID");
    expect(ui.has("proyecto-reservado")).toBe(false);
  });

  it("con las tres rellenas no avisa", async () => {
    setEnv({
      FIREBASE_PROJECT_ID: "p",
      FIREBASE_CLIENT_EMAIL: "c@p.iam",
      FIREBASE_PRIVATE_KEY: '"-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n"',
    });

    const { ui, count } = await doctor();

    expect(count).toBe(0);
    expect(ui.has("Everything is in place.")).toBe(true);
  });

  it("con las credenciales del entorno no avisa aunque estén vacías", async () => {
    setEnv({ FIREBASE_USE_DEFAULT_CREDENTIALS: "true" });

    expect((await doctor()).count).toBe(0);
  });

  it("sin archivo .env lo dice, también como aviso", async () => {
    rmSync(envFile());

    const { code, warnings } = await doctor();

    expect(code).toBe(0);
    expect(warnings).toContain("there is no .env");
    for (const name of VARIABLES) expect(warnings).toContain(name);
  });

  it("un proyecto jwt no recibe ese aviso", async () => {
    rmSync(project(), { recursive: true, force: true });
    await create();
    rmSync(envFile());

    expect((await doctor()).warnings).not.toContain("FIREBASE");
  });
});

describe("doctor en un proyecto firebase con frontend", () => {
  const project = () => join(cwd, "shop");

  function setEnv(folder: "backend" | "frontend", values: Record<string, string>) {
    const path = join(project(), folder, ".env");
    let text = readFileSync(path, "utf8");
    for (const [name, value] of Object.entries(values)) {
      text = text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);
    }
    writeFileSync(path, text);
  }

  async function doctor() {
    const ui = new FakeUi();
    const code = await main(["doctor"], dependencies({ cwd: project(), ui }));
    return {
      code,
      ui,
      warnings: ui.lines.filter((line) => line.startsWith("warn:")),
      errors: ui.lines.filter((line) => line.startsWith("error:")),
    };
  }

  /** Todo relleno, con los proyectos que se digan. */
  function fill(backend: string, web: string) {
    setEnv("backend", {
      FIREBASE_PROJECT_ID: backend,
      FIREBASE_CLIENT_EMAIL: "c@p.iam",
      FIREBASE_PRIVATE_KEY: "k",
    });
    setEnv("frontend", {
      VITE_FIREBASE_API_KEY: "clave-reservada",
      VITE_FIREBASE_AUTH_DOMAIN: "p.firebaseapp.com",
      VITE_FIREBASE_PROJECT_ID: web,
    });
  }

  beforeEach(async () => {
    await create("--auth", "firebase", "--frontend", "react-vite");
  });

  it("recién creado avisa de las variables vacías de las dos carpetas, sin error", async () => {
    const { code, warnings } = await doctor();

    expect(code).toBe(0);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("backend/.env");
    expect(warnings[1]).toContain("frontend/.env");
    for (const name of WEB_VARIABLES) expect(warnings[1]).toContain(name);
  });

  it("nombra solo las que faltan en la web; un espacio cuenta como vacía", async () => {
    fill("uno", "uno");
    setEnv("frontend", { VITE_FIREBASE_API_KEY: '" "' });

    const { warnings } = await doctor();

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("VITE_FIREBASE_API_KEY");
    expect(warnings[0]).not.toContain("VITE_FIREBASE_AUTH_DOMAIN");
  });

  it("con todo relleno y el mismo proyecto no avisa", async () => {
    fill("uno", "uno");

    expect((await doctor()).ui.has("Everything is in place.")).toBe(true);
  });

  it("avisa si la web y la API apuntan a proyectos distintos, sin imprimir valores", async () => {
    fill("proyecto-api", "proyecto-web");

    const { code, ui, warnings } = await doctor();

    expect(code).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("VITE_FIREBASE_PROJECT_ID");
    expect(warnings[0]).toContain("FIREBASE_PROJECT_ID in backend/.env");
    for (const value of ["proyecto-api", "proyecto-web", "clave-reservada"]) {
      expect(ui.has(value)).toBe(false);
    }
  });

  it("con las credenciales del entorno compara el proyecto solo si la API lo declara", async () => {
    fill("", "proyecto-web");
    setEnv("backend", { FIREBASE_USE_DEFAULT_CREDENTIALS: "true" });
    expect((await doctor()).warnings).toEqual([]);

    setEnv("backend", { FIREBASE_PROJECT_ID: "otro" });
    expect((await doctor()).warnings).toHaveLength(1);
  });

  it("frontend/.env.local manda sobre .env, como en Vite", async () => {
    fill("uno", "otro");
    appendFileSync(join(project(), "frontend/.env.local"), "VITE_FIREBASE_PROJECT_ID=uno\n");

    expect((await doctor()).warnings).toEqual([]);
  });

  it("sin frontend/.env lo dice, como aviso", async () => {
    fill("uno", "uno");
    rmSync(join(project(), "frontend/.env"));

    const { code, warnings } = await doctor();

    expect(code).toBe(0);
    expect(warnings).toEqual([expect.stringContaining("there is no frontend/.env")]);
  });

  it("es un error que la web no use el adaptador de Firebase", async () => {
    fill("uno", "uno");
    const path = join(project(), "frontend/src/features/auth/create-auth-provider.ts");
    writeFileSync(path, readFileSync(path, "utf8").replaceAll("createFirebaseAuthProvider", "otro"));

    const { code, errors } = await doctor();

    expect(code).toBe(1);
    expect(errors).toEqual([expect.stringContaining("frontend/src/features/auth")]);
  });

  it("un proyecto jwt con frontend no recibe nada de esto", async () => {
    rmSync(project(), { recursive: true, force: true });
    await create("--frontend", "react-vite");

    expect((await doctor()).ui.lines.join("\n")).not.toMatch(/firebase/i);
  });
});
