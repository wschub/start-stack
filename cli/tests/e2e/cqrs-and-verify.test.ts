import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { findFreePort } from "../../src/ports.ts";
import { processRunner } from "../../src/runner.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";

/**
 * El patrón cqrs, de las dos maneras: elegido al crear el proyecto (y el outbox que requiere, solo) y añadido
 * después con `add pattern`, sobre un proyecto con usuarios ya creados. En los dos casos el proyecto debe
 * pasar su `verify` completo, incluida la integración con Postgres real.
 */
const ARCHITECTURES = ["hexagonal", "clean", "ddd"] as const;
const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-cqrs-"));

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

async function verifyProject(project: string): Promise<void> {
  const doctorUi = new FakeUi();
  const doctor = await main(["doctor"], deps(project, doctorUi));
  expect(doctor, doctorUi.lines.join("\n")).toBe(0);

  const verify = await processRunner.run("npm", ["run", "verify"], { cwd: project });
  expect(verify.code, verify.output.split("\n").slice(-60).join("\n")).toBe(0);
  expect(verify.output).toMatch(/Tests\s+\d+ passed/);
}

describe.each(ARCHITECTURES)("cqrs: %s", (architecture) => {
  it("elegido al crear el proyecto: trae su outbox y pasa el verify", async () => {
    const ui = new FakeUi();
    const name = `cqrs-create-${architecture}`;
    const code = await main(
      ["create", name, "-y", "--architecture", architecture, "--pattern", "cqrs", "--no-database"],
      deps(workspace, ui),
    );
    expect(code, ui.lines.join("\n")).toBe(0);

    await verifyProject(join(workspace, name));
  });

  it("añadido después con add pattern sobre usuarios ya creados: el backfill los deja en el modelo de lectura", async () => {
    const ui = new FakeUi();
    const name = `cqrs-add-${architecture}`;
    const created = await main(
      [
        "create",
        name,
        "-y",
        "--architecture",
        architecture,
        "--pattern",
        "outbox",
        "--no-database",
      ],
      deps(workspace, ui),
    );
    expect(created, ui.lines.join("\n")).toBe(0);
    const project = join(workspace, name);

    const database = await processRunner.run("docker", ["compose", "up", "-d", "--wait"], {
      cwd: project,
    });
    expect(database.code, database.output).toBe(0);
    try {
      expect(await processRunner.run("npm", ["run", "db:migrate"], { cwd: project })).toMatchObject(
        { code: 0 },
      );
      const admin = await processRunner.run(
        "npm",
        [
          "run",
          "admin:create",
          "--",
          "--email",
          "previo@example.com",
          "--first-name",
          "Previo",
          "--last-name",
          "Usuario",
        ],
        { cwd: project, env: { ADMIN_PASSWORD: "una-clave-bastante-larga-1" } },
      );
      expect(admin.code, admin.output).toBe(0);

      const pattern = await main(["add", "pattern", "cqrs", "--migrate"], deps(project, ui));
      expect(pattern, ui.lines.join("\n")).toBe(0);

      await verifyProject(project);
    } finally {
      await processRunner.run("docker", ["compose", "down", "-v"], { cwd: project });
    }
  });
});
