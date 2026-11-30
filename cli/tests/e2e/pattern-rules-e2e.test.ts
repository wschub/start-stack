import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { FakeRunner, FakeUi, dependencies } from "../unit/helpers.ts";

/**
 * Reglas de los patrones sin Docker: la validación corre antes de instalar nada y antes de escribir,
 * así que se puede probar de punta a punta con el CLI real sobre disco real.
 */
const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-rules-"));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

/** Todo el árbol del proyecto (rutas y contenido), para comprobar que no se ha escrito nada. */
function snapshot(root: string, dir = root, out = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) snapshot(root, full, out);
    else out.set(full.slice(root.length), readFileSync(full, "utf8"));
  }
  return out;
}

describe("patrones: reglas de punta a punta", () => {
  it("create con un patrón desconocido se niega y no crea nada", async () => {
    const ui = new FakeUi();
    const runner = new FakeRunner();
    const code = await main(
      [
        "create",
        "rejected-pattern",
        "-y",
        "--pattern",
        "saga",
        "--no-git",
        "--no-install",
        "--no-database",
      ],
      dependencies({ cwd: workspace, ui, runner }),
    );

    expect(code).toBe(1);
    expect(ui.has('Unknown pattern "saga"')).toBe(true);
    expect(readdirSync(workspace)).not.toContain("rejected-pattern");
    expect(runner.runs).toEqual([]);
  });

  it("un proyecto con outbox cuyo manifiesto pasa a microservicios: doctor lo señala", async () => {
    const created = await main(
      [
        "create",
        "shop-ms",
        "-y",
        "--pattern",
        "outbox",
        "--no-git",
        "--no-install",
        "--no-database",
      ],
      dependencies({ cwd: workspace }),
    );
    expect(created).toBe(0);
    setType(join(workspace, "shop-ms"), "microservices");

    const ui = new FakeUi();
    expect(await main(["doctor"], dependencies({ cwd: join(workspace, "shop-ms"), ui }))).toBe(1);
    expect(ui.has('The pattern "outbox" is not available for microservices projects.')).toBe(true);
  });

  it("add pattern en un proyecto de microservicios se niega y no escribe nada", async () => {
    const created = await main(
      ["create", "shop-plain", "-y", "--no-git", "--no-install", "--no-database"],
      dependencies({ cwd: workspace }),
    );
    expect(created).toBe(0);
    const project = join(workspace, "shop-plain");
    setType(project, "microservices");
    const before = snapshot(project);
    const ui = new FakeUi();
    const runner = new FakeRunner();

    const code = await main(
      ["add", "pattern", "outbox"],
      dependencies({ cwd: project, ui, runner }),
    );

    expect(code).toBe(1);
    expect(ui.has('The pattern "outbox" is not available for microservices projects.')).toBe(true);
    expect(snapshot(project)).toEqual(before);
    expect(runner.runs).toEqual([]);
  });
});

function setType(project: string, type: string): void {
  const path = join(project, ".scaffold.json");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  manifest["type"] = type;
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}
