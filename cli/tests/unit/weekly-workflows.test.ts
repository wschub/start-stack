import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

/**
 * La ejecución semanal caza lo que se rompe sin que nadie toque el repositorio (fechas, avisos de dependencias,
 * versiones nuevas). Si se salta pasos o su aviso no funciona, nada se pone en rojo: por eso se comprueba aquí.
 */
const WORKFLOWS = ["verify", "cli-ci", "e2e"] as const;

const read = (name: string): string =>
  readFileSync(new URL(`../../../.github/workflows/${name}.yml`, import.meta.url), "utf8");

const tool = (name: string): string =>
  fileURLToPath(new URL(`../../../tools/${name}`, import.meta.url));

/** Los trabajos de un workflow, por identificador (claves a dos espacios bajo `jobs:`). */
const jobs = (name: string): Map<string, string> => {
  const [, body = ""] = read(name).split(/^jobs:$/m);
  const parts = body.split(/^ {2}([\w-]+):$/m);
  const found = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) found.set(parts[i] ?? "", parts[i + 1] ?? "");
  return found;
};

const job = (workflow: string, id: string): string => jobs(workflow).get(id) ?? "";

/** Los pasos de un trabajo. */
const steps = (body: string): string[] => body.split(/^ {6}- /m).slice(1);

/** Ejecuta el script del paso `diff` del trabajo `changes` y devuelve lo que escribe en GITHUB_OUTPUT. */
const selection = (workflow: string, event: string): string => {
  const block = /- id: diff[\s\S]*?\n {8}run: \|\n((?: {10}.*\n|\n)+)/.exec(read(workflow))?.[1];
  expect(block).toBeDefined();
  const dir = mkdtempSync(join(tmpdir(), "weekly-"));
  const output = join(dir, "output");
  writeFileSync(output, "");
  const run = spawnSync("bash", ["-c", (block ?? "").replace(/^ {10}/gm, "")], {
    cwd: dir,
    env: { ...process.env, EVENT: event, BASE_SHA: "", BEFORE_SHA: "", GITHUB_OUTPUT: output },
    encoding: "utf8",
  });
  const written = readFileSync(output, "utf8").trim();
  rmSync(dir, { recursive: true, force: true });
  expect(run.status).toBe(0);
  return written;
};

/** Lo mismo, para un PR que cambia exactamente `files`: un repositorio de mentira con una base y un commit encima. */
const selectionAfter = (workflow: string, files: string[]): string => {
  const block = /- id: diff[\s\S]*?\n {8}run: \|\n((?: {10}.*\n|\n)+)/.exec(read(workflow))?.[1];
  expect(block).toBeDefined();
  const dir = mkdtempSync(join(tmpdir(), "weekly-"));
  const git = (...args: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      cwd: dir,
      encoding: "utf8",
    });
  git("init", "-q");
  writeFileSync(join(dir, "base.txt"), "base\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const base = git("rev-parse", "HEAD").stdout.trim();
  for (const file of files) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), "cambio\n");
  }
  git("add", "-A");
  git("commit", "-q", "-m", "cambio");
  const output = join(dir, "..", `output-${Date.now()}-${Math.random()}`);
  writeFileSync(output, "");
  const run = spawnSync("bash", ["-c", (block ?? "").replace(/^ {10}/gm, "")], {
    cwd: dir,
    env: {
      ...process.env,
      EVENT: "pull_request",
      BASE_SHA: base,
      BEFORE_SHA: "",
      GITHUB_OUTPUT: output,
    },
    encoding: "utf8",
  });
  const written = readFileSync(output, "utf8").trim();
  rmSync(dir, { recursive: true, force: true });
  rmSync(output, { force: true });
  expect(run.status).toBe(0);
  return written;
};

describe("ejecución semanal", () => {
  it.each(WORKFLOWS)("%s corre los lunes y también a mano", (workflow) => {
    expect(read(workflow)).toMatch(/^ {2}schedule:\n(?: {4}#.*\n)* {4}- cron: "\d+ \d+ \* \* 1"$/m);
    expect(read(workflow)).toMatch(/^ {2}workflow_dispatch:$/m);
  });

  it("verify selecciona todas las maquetas y los frontends en la ejecución programada", () => {
    const matrix = /mockup: \[([^\]]+)\]/.exec(read("verify"))?.[1]?.split(", ") ?? [];

    expect(selection("verify", "schedule")).toBe(
      `areas=${[...matrix, "front-mockup", "next-mockup", "firebase-variants"].join(" ")}`,
    );
  });

  it("cli CI no se salta nada en la ejecución programada", () => {
    expect(selection("cli-ci", "schedule")).toBe("cli=true");
  });

  it("la e2e solo se salta en un PR sin etiqueta", () => {
    expect(job("e2e", "e2e")).toContain("if: github.event_name != 'pull_request' ||");
  });

  // Con el mismo grupo que un push a main, una de las dos ejecuciones cancelaría a la otra.
  it.each(WORKFLOWS)("%s no comparte grupo de concurrencia con los push a main", (workflow) => {
    expect(read(workflow)).toMatch(/^ {2}group: .*&& '-semanal' \|\| ''/m);
  });

  it.each(["frontend", "next"])("%s audita producción en cada ejecución", (id) => {
    const audit = steps(job("verify", id)).find((step) =>
      step.startsWith("run: npm audit --omit=dev --audit-level=high"),
    );

    expect(audit).toContain("if: env.RUN == 'true'\n");
  });

  it.each([
    ["verify", "build"],
    ["verify", "frontend"],
    ["verify", "next"],
    ["cli-ci", "quality"],
  ])(
    "%s · %s informa de las dependencias de desarrollo solo en la semanal, sin fallar",
    (w, id) => {
      const report = steps(job(w, id)).find((step) => step.includes("npm audit --include=dev"));

      expect(report).toContain("env.WEEKLY == 'true'");
      expect(report).toContain("npm audit --include=dev || true");
      expect(report).toContain("GITHUB_STEP_SUMMARY");
    },
  );

  it("la integración con el reloj adelantado corre solo en la semanal", () => {
    const shifted = steps(job("verify", "integration")).find((step) =>
      step.includes("future-clock.mjs --integration"),
    );

    expect(shifted).toContain("env.WEEKLY == 'true'");
  });

  describe("auditoría de las variantes de Firebase", () => {
    const LOCK = "cli/variants/firebase/hexagonal/files/package-lock.json";

    it("un PR que toca el lock de una variante dispara el trabajo (también el de Dependabot)", () => {
      expect(selectionAfter("verify", [LOCK])).toBe("areas=firebase-variants");
      expect(selectionAfter("verify", ["cli/variants/firebase/mvc/files/package.json"])).toBe(
        "areas=firebase-variants",
      );
    });

    it("un PR que no toca las variantes no lo dispara, y uno de una maqueta tampoco", () => {
      expect(selectionAfter("verify", ["README.md"])).toBe("areas=");
      expect(selectionAfter("verify", ["hex-mockup/package-lock.json"])).toBe("areas=hex-mockup");
    });

    it("un PR que toca next-mockup prueba solo esa maqueta, y también audita su lock", () => {
      expect(selectionAfter("verify", ["next-mockup/package-lock.json"])).toBe("areas=next-mockup");
      expect(job("verify", "variants")).toMatch(
        /RUN: .*'firebase-variants'.* \|\| .*'next-mockup'/,
      );
    });

    it("cambiar el workflow o tools/ lo prueba todo, también las variantes", () => {
      expect(selectionAfter("verify", ["tools/audit-variants.mjs"])).toContain("firebase-variants");
    });

    it("el trabajo audita producción en cada ejecución y falla si hay una alta", () => {
      const audit = steps(job("verify", "variants")).find((step) =>
        step.includes("node tools/audit-variants.mjs"),
      );

      expect(audit).toBeDefined();
      expect(audit).toContain("if: env.RUN == 'true'\n");
      expect(audit).not.toContain("--include-dev");
      expect(audit).not.toContain("|| true");
    });

    it("el trabajo informa de desarrollo solo en la semanal, sin fallar", () => {
      const report = steps(job("verify", "variants")).find((step) =>
        step.includes("--include-dev"),
      );

      expect(report).toContain("env.RUN == 'true' && env.WEEKLY == 'true'");
      expect(report).toContain("node tools/audit-variants.mjs --include-dev || true");
      expect(report).toContain("GITHUB_STEP_SUMMARY");
    });

    it("el trabajo no necesita permisos de escritura", () => {
      expect(job("verify", "variants")).not.toContain("write");
    });
  });

  it.each(WORKFLOWS)("%s avisa si falla cualquiera de sus trabajos", (workflow) => {
    const notice = job(workflow, "aviso");
    const others = [...jobs(workflow).keys()].filter((id) => id !== "aviso");
    const needs = /needs: \[([^\]]+)\]/.exec(notice)?.[1]?.split(", ") ?? [];

    expect(needs.sort()).toEqual(others.sort());
    expect(notice).toContain("contains(needs.*.result, 'failure')");
    expect(notice).toContain("contains(needs.*.result, 'cancelled')");
    expect(notice).toContain("github.ref == 'refs/heads/main'");
    expect(notice).toContain("node tools/weekly-alert.mjs");
  });

  it.each(WORKFLOWS)("%s solo da issues: write al trabajo de aviso", (workflow) => {
    expect(read(workflow).match(/issues: write/g)).toHaveLength(1);
    expect(job(workflow, "aviso")).toContain("issues: write");
  });

  // Las pruebas de los workflows y de tools/ viven en cli/: un PR que solo los toque tiene que ejecutarlas.
  it.each([".github/workflows/verify.yml", ".github/workflows/e2e.yml", "tools/weekly-alert.mjs"])(
    "cli CI ejecuta las pruebas si cambia %s",
    (file) => {
      const pattern = /pattern='([^']+)'/.exec(read("cli-ci"))?.[1] ?? "";

      expect(file).toMatch(new RegExp(pattern));
    },
  );
});

describe.skipIf(process.platform === "win32")("herramientas de la ejecución semanal", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const workspace = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "weekly-"));
    dirs.push(dir);
    mkdirSync(join(dir, "bin"));
    return dir;
  };

  const fake = (dir: string, command: string, script: string): void => {
    writeFileSync(join(dir, "bin", command), `#!/usr/bin/env node\n${script}`);
    chmodSync(join(dir, "bin", command), 0o755);
  };

  const run = (dir: string, args: string[]) =>
    spawnSync(process.execPath, args, {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH ?? ""}`,
        RUN_URL: "https://example.com/runs/7",
      },
      encoding: "utf8",
    });

  /** `gh` de mentira: anota cada llamada y responde a `issue list` con las incidencias dadas. */
  const alert = (issues: { number: number; title: string }[]) => {
    const dir = workspace();
    const log = join(dir, "calls");
    writeFileSync(log, "");
    fake(
      dir,
      "gh",
      `const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args[1] === "list") console.log(${JSON.stringify(JSON.stringify(issues))});
`,
    );
    const result = run(dir, [tool("weekly-alert.mjs"), "verify"]);
    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
    return { status: result.status, calls };
  };

  const TITLE = "La ejecución semanal de verify está en rojo";

  it("abre una incidencia si no hay ninguna abierta", () => {
    const { status, calls } = alert([{ number: 3, title: "otra cosa" }]);

    expect(status).toBe(0);
    expect(calls.map((call) => call[1])).toEqual(["list", "create"]);
    expect(calls[1]).toContain(TITLE);
    expect(calls[1]?.join(" ")).toContain("https://example.com/runs/7");
  });

  it("actualiza la que ya está abierta en vez de abrir otra", () => {
    const { status, calls } = alert([{ number: 12, title: TITLE }]);

    expect(status).toBe(0);
    expect(calls.map((call) => call[1])).toEqual(["list", "comment"]);
    expect(calls[1]).toContain("12");
    expect(calls[1]?.join(" ")).toContain("https://example.com/runs/7");
  });

  it("falla si gh falla, para que el aviso perdido se vea", () => {
    const dir = workspace();
    fake(dir, "gh", "process.exit(1);\n");

    expect(run(dir, [tool("weekly-alert.mjs"), "verify"]).status).not.toBe(0);
  });

  it("future-clock --integration corre solo la integración, +366 días y con testigo", () => {
    const dir = workspace();
    mkdirSync(join(dir, "tests/unit"), { recursive: true });
    mkdirSync(join(dir, "tests/integration"), { recursive: true });
    const log = join(dir, "calls");
    fake(
      dir,
      "npx",
      `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  args: process.argv.slice(2),
  days: process.env.CLOCK_SHIFT_DAYS,
  canary: fs.existsSync("tests/integration/zz-future-clock.test.ts"),
}) + "\\n");
`,
    );

    const result = run(dir, [tool("future-clock.mjs"), "--integration", "."]);

    expect(result.status).toBe(0);
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
      JSON.stringify({
        args: ["vitest", "run", "--project", "integration"],
        days: "366",
        canary: true,
      }),
    ]);
  });

  describe("audit-variants", () => {
    /** Variantes de mentira: `<raíz>/<variante>/<arquitectura>/files/{package.json,package-lock.json}`. */
    const variants = (layout: Record<string, string[]>): string => {
      const dir = workspace();
      for (const [name, files] of Object.entries(layout)) {
        const files_ = join(dir, "variants", name, "files");
        mkdirSync(files_, { recursive: true });
        for (const file of files) writeFileSync(join(files_, file), `{"from":"${name}"}\n`);
      }
      return dir;
    };

    /** `npm` de mentira: anota argumentos y los archivos que ve en su directorio; falla en las variantes dadas. */
    const audit = (dir: string, failing: string[], args: string[]) => {
      const log = join(dir, "calls");
      writeFileSync(log, "");
      fake(
        dir,
        "npm",
        `const fs = require("node:fs");
const lock = fs.existsSync("package-lock.json") ? JSON.parse(fs.readFileSync("package.json", "utf8")).from : null;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  args: process.argv.slice(2),
  files: fs.readdirSync(".").sort(),
  from: lock,
}) + "\\n");
process.exit(${JSON.stringify(failing)}.includes(lock) ? 1 : 0);
`,
      );
      const result = run(dir, [
        tool("audit-variants.mjs"),
        "--root",
        join(dir, "variants"),
        ...args,
      ]);
      const calls = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { args: string[]; files: string[]; from: string });
      return { result, calls };
    };

    const BOTH = ["package-lock.json", "package.json"];
    const LAYOUT = { "firebase/hexagonal": BOTH, "firebase/ddd": BOTH, "otra/mvc": BOTH };

    it("audita cada variante, solo producción y sin instalar", () => {
      const { result, calls } = audit(variants(LAYOUT), [], []);

      expect(result.status).toBe(0);
      expect(calls.map((call) => call.from).sort()).toEqual([
        "firebase/ddd",
        "firebase/hexagonal",
        "otra/mvc",
      ]);
      for (const call of calls) {
        expect(call.args).toEqual([
          "audit",
          "--package-lock-only",
          "--omit=dev",
          "--audit-level=high",
        ]);
        expect(call.files).toEqual(BOTH);
      }
    });

    it("falla si una variante tiene una vulnerabilidad alta, pero audita todas y la nombra", () => {
      const { result, calls } = audit(variants(LAYOUT), ["firebase/ddd"], []);

      expect(result.status).toBe(1);
      expect(calls).toHaveLength(3);
      expect(result.stderr).toContain("firebase/ddd");
      expect(result.stderr).not.toContain("firebase/hexagonal");
    });

    it("--include-dev informa de todo, desarrollo incluido, sin nivel mínimo", () => {
      const { calls } = audit(variants(LAYOUT), [], ["--include-dev"]);

      expect(calls).toHaveLength(3);
      for (const call of calls) {
        expect(call.args).toEqual(["audit", "--package-lock-only", "--include=dev"]);
      }
    });

    it("una variante sin lock no se salta en silencio: falla", () => {
      const { result, calls } = audit(
        variants({ "firebase/hexagonal": BOTH, "firebase/mvc": ["package.json"] }),
        [],
        [],
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("firebase/mvc");
      expect(calls.map((call) => call.from)).toEqual(["firebase/hexagonal"]);
    });

    it("sin ninguna variante falla: una raíz mal escrita no puede dar luz verde", () => {
      const dir = workspace();
      mkdirSync(join(dir, "variants"));

      const { result } = audit(dir, [], []);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("ninguna variante");
    });

    it("por defecto recorre todas las variantes que hay en cli/variants, y next-mockup", () => {
      const dir = workspace();
      const log = join(dir, "calls");
      writeFileSync(log, "");
      fake(
        dir,
        "npm",
        `require("node:fs").appendFileSync(${JSON.stringify(log)}, process.cwd() + "\\n");\n`,
      );
      const root = fileURLToPath(new URL("../../variants", import.meta.url));
      const variantNames = readdirSync(root).flatMap((variant) =>
        readdirSync(join(root, variant)).map((architecture) => `${variant}/${architecture}`),
      );
      const expected = [...variantNames, "next-mockup"];

      const result = run(dir, [tool("audit-variants.mjs")]);

      expect(result.status).toBe(0);
      expect(variantNames.length).toBeGreaterThanOrEqual(4);
      expect(result.stdout.match(/^== (\S+)$/gm)?.sort()).toEqual(
        expected.map((name) => `== ${name}`).sort(),
      );
      expect(readFileSync(log, "utf8").trim().split("\n")).toHaveLength(expected.length);
    });
  });
});
