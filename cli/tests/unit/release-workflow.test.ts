import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

/**
 * La publicación en npm desde CI (trusted publishing, sin tokens). Si alguien le quita una guarda, nada se pone
 * en rojo hasta el día de publicar: por eso se comprueba aquí, igual que la ejecución semanal.
 */
const read = (): string =>
  readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8");

const tool = (name: string): string =>
  fileURLToPath(new URL(`../../../tools/${name}`, import.meta.url));

/** El workflow sin comentarios: los comentarios pueden nombrar lo que el código no debe usar. */
const code = (): string =>
  read()
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");

/** Los trabajos, por identificador (claves a dos espacios bajo `jobs:`). */
const jobs = (): Map<string, string> => {
  const [, body = ""] = code().split(/^jobs:$/m);
  const parts = body.split(/^ {2}([\w-]+):$/m);
  const found = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) found.set(parts[i] ?? "", parts[i + 1] ?? "");
  return found;
};

const job = (id: string): string => jobs().get(id) ?? "";

/** Los pasos de un trabajo. */
const steps = (body: string): string[] => body.split(/^ {6}- /m).slice(1);

const indexOfStep = (body: string, ...needles: string[]): number =>
  steps(body).findIndex((step) => needles.every((needle) => step.includes(needle)));

describe("release.yml", () => {
  it("se dispara con un tag vX.Y.Z y a mano, y con nada más", () => {
    const on = /^on:\n([\s\S]*?)^\S/m.exec(code())?.[1] ?? "";

    expect(on).toMatch(/^ {2}push:\n {4}tags: \["v\*\.\*\.\*"\]$/m);
    expect(on).toMatch(/^ {2}workflow_dispatch:$/m);
    expect(on).not.toMatch(/pull_request|schedule|branches/);
  });

  it("no usa tokens ni OTP ni secretos", () => {
    const text = code();

    expect(text).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN|_authToken/);
    expect(text).not.toMatch(/--otp/);
    expect(text).not.toMatch(/secrets\./);
  });

  it("los permisos son de lectura y id-token: write solo está en el trabajo que publica", () => {
    const top = /^permissions:\n((?: {2}.*\n)+)/m.exec(code())?.[1] ?? "";

    expect(top).toBe("  contents: read\n");
    expect(code().match(/id-token: write/g)).toHaveLength(1);
    expect(job("publish")).toContain("id-token: write");
    expect(code().match(/: write/g)).toHaveLength(1);
  });

  it("el trabajo que publica pide aprobación del entorno npm-publish", () => {
    expect(job("publish")).toMatch(/^ {4}environment: npm-publish$/m);
    expect(code().match(/environment:/g)).toHaveLength(1);
  });

  it("solo publica un tag; a mano solo ensaya, sin entorno ni id-token", () => {
    expect(job("publish")).toContain("if: github.event_name == 'push'");
    expect(job("publish")).not.toContain("--dry-run");

    const dry = job("dry-run");
    expect(dry).toContain("if: github.event_name == 'workflow_dispatch'");
    expect(dry).not.toContain("environment:");
    expect(dry).not.toContain("id-token");
    expect(dry.match(/npm publish --dry-run/g)).toHaveLength(2);
    expect(dry).toContain("working-directory: cli");
    expect(dry).toContain("working-directory: create-start-stack");
  });

  it("antes de publicar comprueba el tag, las versiones y el CI de ese commit", () => {
    const checks = job("checks");

    expect(checks).toContain("node tools/release-check.mjs");
    expect(checks).toMatch(/actions: read/);
    for (const id of ["publish", "dry-run"]) expect(job(id)).toMatch(/needs: checks$/m);
  });

  it("si el tag no trae las herramientas, falla pronto y claro, antes de ejecutarlas", () => {
    const checks = job("checks");
    const guard = indexOfStep(
      checks,
      "tools/release-check.mjs",
      "tools/wait-for-npm.mjs",
      "::error::",
    );
    const run = indexOfStep(checks, "node tools/release-check.mjs");

    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(run);
    expect(steps(checks)[guard]).toContain("anterior");
  });

  it("publica start-stack, espera a que npm lo devuelva y solo entonces publica create-start-stack", () => {
    const publish = job("publish");
    const first = indexOfStep(publish, "working-directory: cli", "npm publish");
    const wait = indexOfStep(publish, "tools/wait-for-npm.mjs start-stack ");
    const second = indexOfStep(publish, "working-directory: create-start-stack", "npm publish");

    expect(first).toBeGreaterThanOrEqual(0);
    expect(wait).toBeGreaterThan(first);
    expect(second).toBeGreaterThan(wait);
  });

  it("fija npm y comprueba que sirve para trusted publishing (>= 11.5.1) antes de publicar", () => {
    const publish = job("publish");
    const check = indexOfStep(publish, "11.5.1");
    const first = indexOfStep(publish, "working-directory: cli", "npm publish");

    expect(code()).toMatch(/^ {2}NPM_VERSION: "11\.\d+\.\d+"$/m);
    expect(publish).toContain('npm install --global "npm@${NPM_VERSION}"');
    expect(check).toBeGreaterThanOrEqual(0);
    expect(check).toBeLessThan(first);
  });

  it.each([
    ["11.4.9", 1],
    ["11.5.0", 1],
    ["10.9.2", 1],
    ["11.5.1", 0],
    ["11.21.3", 0],
    ["12.0.2", 0],
  ])("la comprobación de npm con la versión %s sale con %i", (version, status) => {
    const snippet = /node -e '([^']+)' "\$have"/.exec(job("publish"))?.[1];
    expect(snippet).toBeDefined();

    const result = spawnSync(process.execPath, ["-e", snippet ?? "", version], {
      encoding: "utf8",
    });

    expect(result.status).toBe(status);
  });

  it("una repetición tras un fallo a medias no vuelve a publicar lo ya publicado", () => {
    for (const dir of ["cli", "create-start-stack"]) {
      const publish = steps(job("publish")).find(
        (step) => step.includes(`working-directory: ${dir}`) && step.includes("npm publish"),
      );

      expect(publish).toContain("npm view");
      expect(publish).toContain("--prefer-online");
    }
  });

  it.skipIf(spawnSync("actionlint", ["-version"]).error !== undefined)("pasa actionlint", () => {
    const result = spawnSync(
      "actionlint",
      [fileURLToPath(new URL("../../../.github/workflows/release.yml", import.meta.url))],
      {
        encoding: "utf8",
      },
    );

    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});

describe.skipIf(process.platform === "win32")("herramientas de la publicación", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const workspace = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "release-"));
    dirs.push(dir);
    mkdirSync(join(dir, "bin"));
    return dir;
  };

  const fake = (dir: string, command: string, script: string): void => {
    writeFileSync(join(dir, "bin", command), `#!/usr/bin/env node\n${script}`);
    chmodSync(join(dir, "bin", command), 0o755);
  };

  const run = (dir: string, args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, args, {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH ?? ""}`,
        ...env,
      },
      encoding: "utf8",
    });

  it("la guarda del workflow falla con un mensaje claro cuando el tag no trae las herramientas", () => {
    const step = steps(job("checks")).find((candidate) => candidate.includes("::error::")) ?? "";
    const script = /run: \|\n((?: {10}.*\n)+)/.exec(step)?.[1]?.replace(/^ {10}/gm, "") ?? "";
    const dir = workspace();
    mkdirSync(join(dir, "tools"));
    writeFileSync(join(dir, "tools", "release-check.mjs"), "");

    const result = spawnSync("bash", ["-c", script], {
      cwd: dir,
      env: { ...process.env, TAG: "v0.1.2" },
      encoding: "utf8",
    });

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("tools/wait-for-npm.mjs");
    expect(result.stdout + result.stderr).toContain("v0.1.2");
  });

  describe("release-check", () => {
    const git = (dir: string, ...args: string[]) =>
      spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        cwd: dir,
        encoding: "utf8",
      });

    const manifest = (version: string, dependency = `^${version}`): [string, string] => [
      JSON.stringify({ name: "start-stack", version }),
      JSON.stringify({
        name: "create-start-stack",
        version,
        dependencies: { "start-stack": dependency },
      }),
    ];

    const commit = (
      dir: string,
      version: string,
      dependency?: string,
      tools: string[] = ["release-check.mjs", "wait-for-npm.mjs"],
    ): string => {
      const [cli, create] = manifest(version, dependency);
      mkdirSync(join(dir, "tools"), { recursive: true });
      for (const tool of tools) writeFileSync(join(dir, "tools", tool), "");
      mkdirSync(join(dir, "cli"), { recursive: true });
      mkdirSync(join(dir, "create-start-stack"), { recursive: true });
      writeFileSync(join(dir, "cli", "package.json"), cli);
      writeFileSync(join(dir, "create-start-stack", "package.json"), create);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", `v${version}`);
      return git(dir, "rev-parse", "HEAD").stdout.trim();
    };

    type Runs = { workflowName: string; status: string; conclusion: string }[];
    const green = (names = ["verify", "cli CI", "e2e", "actionlint"]): Runs =>
      names.map((workflowName) => ({ workflowName, status: "completed", conclusion: "success" }));

    /**
     * Un repositorio de mentira: `main` con la versión 0.1.2 y un `gh` de mentira que responde con `runs`.
     * `onMain` decide si el commit del tag está en `origin/main`.
     */
    const release = (options: {
      tag?: string;
      runs?: Runs;
      onMain?: boolean;
      version?: string;
      dependency?: string;
      tools?: string[];
    }) => {
      const dir = workspace();
      git(dir, "init", "-q", "-b", "main");
      writeFileSync(join(dir, "base.txt"), "base\n");
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "base");
      let sha: string;
      if (options.onMain === false) {
        git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
        git(dir, "switch", "-q", "-c", "otra");
        sha = commit(dir, options.version ?? "0.1.2", options.dependency, options.tools);
      } else {
        sha = commit(dir, options.version ?? "0.1.2", options.dependency, options.tools);
        git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
      }
      const tag = options.tag ?? "v0.1.2";
      git(dir, "tag", tag, sha);
      const log = join(dir, "gh-calls");
      writeFileSync(log, "");
      writeFileSync(join(dir, "gh-runs.json"), JSON.stringify(options.runs ?? green()));
      fake(
        dir,
        "gh",
        `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");
process.stdout.write(fs.readFileSync("gh-runs.json", "utf8"));
`,
      );
      const result = run(dir, [tool("release-check.mjs"), tag]);
      const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
      return { result, calls, sha };
    };

    it("deja pasar un tag de main con las versiones iguales y el CI en verde", () => {
      const { result, calls, sha } = release({});

      expect(result.status).toBe(0);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain(sha);
      expect(calls[0]).toContain("--branch");
    });

    it.each(["v0.1.2-test", "0.1.2", "v0.1", "v0.1.2.1", "vx.y.z"])(
      "rechaza el tag %s, que no es vX.Y.Z, sin llegar a consultar el CI",
      (tag) => {
        const { result, calls } = release({ tag });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain("vX.Y.Z");
        expect(calls).toEqual([]);
      },
    );

    it.each(["release-check.mjs", "wait-for-npm.mjs"])(
      "da un error claro y temprano si el tag no trae tools/%s (tag anterior al #60)",
      (missing) => {
        const tools = ["release-check.mjs", "wait-for-npm.mjs"].filter((tool) => tool !== missing);
        const { result, calls } = release({ tools });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`tools/${missing}`);
        expect(result.stderr).toContain("anterior");
        expect(result.stderr).toContain("v0.1.2");
        expect(calls).toEqual([]);
      },
    );

    it("rechaza un tag que apunta a un commit que no está en main", () => {
      const { result } = release({ onMain: false });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("main");
    });

    it("rechaza un tag cuya versión no coincide con la de los package.json", () => {
      const { result } = release({ tag: "v0.1.3" });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("0.1.3");
      expect(result.stderr).toContain("0.1.2");
    });

    it("rechaza un create-start-stack que no exige la versión nueva de start-stack", () => {
      const { result } = release({ dependency: "^0.1.1" });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("create-start-stack");
      expect(result.stderr).toContain("^0.1.2");
    });

    it.each(["verify", "cli CI", "e2e", "actionlint"])("rechaza si %s está en rojo", (name) => {
      const runs = green().map((run) =>
        run.workflowName === name ? { ...run, conclusion: "failure" } : run,
      );
      const { result } = release({ runs });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(name);
    });

    it("rechaza si el e2e aún no ha terminado", () => {
      const runs = green().map((run) =>
        run.workflowName === "e2e" ? { ...run, status: "in_progress", conclusion: "" } : run,
      );
      const { result } = release({ runs });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("e2e");
    });

    it("rechaza si falta por completo la ejecución de un workflow", () => {
      const { result } = release({ runs: green(["verify", "cli CI", "actionlint"]) });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("e2e");
    });

    it("cuenta la ejecución más reciente: un fallo ya repetido en verde no bloquea", () => {
      // `gh run list` devuelve primero la más nueva.
      const runs: Runs = [
        ...green(),
        { workflowName: "e2e", status: "completed", conclusion: "failure" },
      ];

      expect(release({ runs }).result.status).toBe(0);
    });

    it("cuenta la ejecución más reciente: un verde viejo no tapa un fallo nuevo", () => {
      const runs: Runs = [
        { workflowName: "e2e", status: "completed", conclusion: "failure" },
        ...green(),
      ];

      expect(release({ runs }).result.status).toBe(1);
    });
  });

  describe("wait-for-npm", () => {
    /** `npm` de mentira: devuelve la versión a partir de la llamada `visibleFrom` (0 = nunca). */
    const wait = (visibleFrom: number, attempts = 5) => {
      const dir = workspace();
      const log = join(dir, "calls");
      writeFileSync(log, "");
      fake(
        dir,
        "npm",
        `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");
const calls = fs.readFileSync(${JSON.stringify(log)}, "utf8").trim().split("\\n").length;
if (${visibleFrom} > 0 && calls >= ${visibleFrom}) console.log("0.1.2");
else process.exit(1);
`,
      );
      const result = run(dir, [tool("wait-for-npm.mjs"), "start-stack", "0.1.2"], {
        WAIT_ATTEMPTS: String(attempts),
        WAIT_INTERVAL_SECONDS: "0",
      });
      const calls = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[]);
      return { result, calls };
    };

    it("sale en cuanto npm devuelve la versión, preguntando con --prefer-online", () => {
      const { result, calls } = wait(3);

      expect(result.status).toBe(0);
      expect(calls).toHaveLength(3);
      expect(calls[0]).toEqual(["view", "start-stack@0.1.2", "version", "--prefer-online"]);
    });

    it("falla al agotar los intentos y no sigue: create-start-stack no se publicaría", () => {
      const { result, calls } = wait(0, 4);

      expect(result.status).toBe(1);
      expect(calls).toHaveLength(4);
      expect(result.stderr).toContain("start-stack@0.1.2");
    });

    it("no da por buena una versión distinta de la pedida", () => {
      const dir = workspace();
      fake(dir, "npm", 'console.log("0.1.1");\n');
      const result = run(dir, [tool("wait-for-npm.mjs"), "start-stack", "0.1.2"], {
        WAIT_ATTEMPTS: "2",
        WAIT_INTERVAL_SECONDS: "0",
      });

      expect(result.status).toBe(1);
    });
  });
});
