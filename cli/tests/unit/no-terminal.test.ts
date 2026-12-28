import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const BIN = fileURLToPath(new URL("../../src/bin.ts", import.meta.url));
let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "start-stack-no-terminal-"));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

/** El comando de verdad, en su proceso y sin terminal. `open`: un pipe que nadie cierra, lo que antes colgaba. */
function run(args: string[], stdin: "open" | "closed") {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd, stdio: "pipe" });
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    if (stdin === "closed") child.stdin.end();
    child.on("close", (code) => {
      clearTimeout(timer);
      // Sin los saltos y barras con los que clack parte las líneas largas.
      resolve({ code, output: output.replace(/[\s│]+/g, " ") });
    });
  });
}

// Con todo indicado, lo único que queda por preguntar es la confirmación.
const EVERYTHING = [
  ...["--type", "monolith", "--architecture", "hexagonal", "--language", "node", "--auth", "jwt"],
  ...["--frontend", "none", "--package-manager", "npm", "--pattern", "outbox"],
  ...["--no-docker", "--no-git", "--no-install", "--no-database"],
];

describe("create sin terminal interactiva", { timeout: 30_000 }, () => {
  it.each([
    ["sin opciones", [], "open", "Project name"],
    ["sin opciones", [], "closed", "Project name"],
    ["con todas las opciones", ["shop", ...EVERYTHING], "open", "Generate this project?"],
    ["con todas las opciones", ["shop", ...EVERYTHING], "closed", "Generate this project?"],
  ] as const)(
    "%s %j (stdin %s) termina con un error que menciona -y",
    async (_, args, stdin, question) => {
      const { code, output } = await run(["create", ...args], stdin);

      expect(code, output).toBe(1);
      expect(output).toContain(question);
      expect(output).toContain("not an interactive terminal");
      expect(output).toContain("Add -y (--yes)");
      expect(output).not.toContain("bin.ts");
      expect(readdirSync(cwd)).toEqual([]);
    },
  );

  it("con -y genera el proyecto", async () => {
    const { code, output } = await run(["create", "shop", "-y", ...EVERYTHING], "open");

    expect(code, output).toBe(0);
    expect(readdirSync(cwd)).toEqual(["shop"]);
  });
});
