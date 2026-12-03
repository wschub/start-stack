import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../../src/cli.ts";
import { dependencies, FakeRunner, FakeUi } from "../helpers.ts";

const VARIABLES = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];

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
