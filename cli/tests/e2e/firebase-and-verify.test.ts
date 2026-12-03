import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { findFreePort } from "../../src/ports.ts";
import { ARCHITECTURES } from "../../src/registry.ts";
import { processRunner } from "../../src/runner.ts";
import { supportedArchitectures } from "../../src/variants/layer.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";
import { runVerify } from "./verify.ts";

/**
 * La variante de autenticación `firebase`, de punta a punta y con el CLI de verdad: se genera cada
 * arquitectura que ya tiene la capa, se instala y pasa su propio `verify`; con un módulo añadido
 * (con migración) y con los patrones `outbox` y `cqrs`. Las pruebas del proyecto usan un proveedor de
 * identidad en memoria: no hace falta Firebase ni emulador. Necesita Docker y red.
 */
const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-firebase-"));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function deps(cwd: string, ui: FakeUi) {
  return {
    prompter: new ScriptedPrompter([]),
    ui,
    runner: processRunner,
    cwd,
    cliVersion: "0.0.0-e2e",
    findFreePort: () => findFreePort(),
  };
}

describe.each(supportedArchitectures("firebase", ARCHITECTURES))("firebase: %s", (architecture) => {
  it("se genera, se instala y pasa su propio verify, sin ensuciar el árbol", async () => {
    const ui = new FakeUi();
    const name = `fb-${architecture}`;

    const code = await main(
      [
        "create",
        name,
        "--yes",
        "--auth",
        "firebase",
        "--architecture",
        architecture,
        "--no-database",
      ],
      deps(workspace, ui),
    );
    expect(code, ui.lines.join("\n")).toBe(0);

    const project = join(workspace, name);
    const verify = await runVerify(project);
    expect(verify.code, verify.output.split("\n").slice(-40).join("\n")).toBe(0);
    expect(verify.output).toMatch(/Tests\s+\d+ passed/);

    const status = await processRunner.run("git", ["status", "--short"], { cwd: project });
    expect(status.output.trim()).toBe("");

    const doctorUi = new FakeUi();
    expect(await main(["doctor"], deps(project, doctorUi)), doctorUi.lines.join("\n")).toBe(0);
    // Recién creado, lo único pendiente son las credenciales.
    expect(doctorUi.has("FIREBASE_PRIVATE_KEY")).toBe(true);
    expect(doctorUi.has("0 problem(s), 1 warning(s).")).toBe(true);
  });

  it("add module con migración y doctor: el módulo pasa el verify de la variante", async () => {
    const ui = new FakeUi();
    const name = `fb-add-${architecture}`;
    expect(
      await main(
        [
          "create",
          name,
          "--yes",
          "--auth",
          "firebase",
          "--architecture",
          architecture,
          "--no-database",
        ],
        deps(workspace, ui),
      ),
      ui.lines.join("\n"),
    ).toBe(0);
    const project = join(workspace, name);

    const database = await processRunner.run("docker", ["compose", "up", "-d", "--wait"], {
      cwd: project,
    });
    expect(database.code, database.output).toBe(0);
    try {
      const added = await main(
        ["add", "module", "order-items", "--entity", "order-item", "--path", "orders", "--migrate"],
        deps(project, ui),
      );
      expect(added, ui.lines.join("\n")).toBe(0);

      const envFile = join(project, ".env");
      writeFileSync(
        envFile,
        readFileSync(envFile, "utf8").replace(
          /^FIREBASE_USE_DEFAULT_CREDENTIALS=.*$/m,
          "FIREBASE_USE_DEFAULT_CREDENTIALS=true",
        ),
      );
      const doctorUi = new FakeUi();
      expect(await main(["doctor"], deps(project, doctorUi)), doctorUi.lines.join("\n")).toBe(0);
      expect(doctorUi.has("Everything is in place.")).toBe(true);

      const verify = await runVerify(project);
      expect(verify.code, verify.output.split("\n").slice(-60).join("\n")).toBe(0);
    } finally {
      await processRunner.run("docker", ["compose", "down", "-v"], { cwd: project });
    }
  });

  it("con los patrones outbox y cqrs la variante sigue pasando su verify", async () => {
    const ui = new FakeUi();
    const name = `fb-patterns-${architecture}`;
    const supportsCqrs = architecture !== "mvc";
    const patterns = supportsCqrs ? ["--pattern", "cqrs"] : ["--pattern", "outbox"];

    const code = await main(
      [
        "create",
        name,
        "--yes",
        "--auth",
        "firebase",
        "--architecture",
        architecture,
        "--no-database",
        ...patterns,
      ],
      deps(workspace, ui),
    );
    expect(code, ui.lines.join("\n")).toBe(0);

    const project = join(workspace, name);
    const verify = await runVerify(project);
    expect(verify.code, verify.output.split("\n").slice(-60).join("\n")).toBe(0);
    const doctorUi = new FakeUi();
    expect(await main(["doctor"], deps(project, doctorUi)), doctorUi.lines.join("\n")).toBe(0);
  });
});
