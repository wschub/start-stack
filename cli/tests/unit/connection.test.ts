import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { connectionWarnings, proxySecretWarnings } from "../../src/connection.ts";
import { diagnose } from "../../src/doctor.ts";
import { generateSecret } from "../../src/generate.ts";
import { dependencies, FakeUi } from "./helpers.ts";

const warningsOf = (
  web: string | undefined,
  api: string | undefined,
  extra: { local?: string; viteConfig?: string } = {},
) =>
  connectionWarnings({
    web: { content: web, local: extra.local, path: "frontend/.env" },
    api: { content: api, path: "backend/.env" },
    viteConfig: extra.viteConfig,
  });

const API = "PORT=3000\nCORS_ORIGINS=http://localhost:5173\n";
const WEB = "VITE_API_URL=http://localhost:3000\n";

describe("connectionWarnings", () => {
  it.each([
    ["lo que se genera", WEB, API],
    ["sin VITE_API_URL ni PORT, los valores por defecto", "", "CORS_ORIGINS=http://localhost:5173"],
    ["varios orígenes, con espacios", WEB, "CORS_ORIGINS=https://a.example, http://localhost:5173"],
    ["una ruta: mismo origen", "VITE_API_URL=/api", "CORS_ORIGINS="],
    ["una API desplegada: su CORS no está aquí", "VITE_API_URL=https://api.example.com", ""],
    ["el puerto del contenedor", "VITE_API_URL=http://localhost:3100", `${API}API_PORT=3100`],
    ["sin el .env de la API no se puede saber", WEB, undefined],
  ])("no avisa: %s", (_, web, api) => {
    expect(warningsOf(web, api)).toEqual([]);
  });

  it("avisa si la web llama a otro puerto", () => {
    const [warning, ...rest] = warningsOf("VITE_API_URL=http://localhost:4000", API);

    expect(rest).toEqual([]);
    expect(warning).toContain("VITE_API_URL in frontend/.env uses port 4000");
    expect(warning).toContain("PORT in backend/.env is 3000");
  });

  it.each([
    "",
    "CORS_ORIGINS=",
    "CORS_ORIGINS=http://localhost:5173/",
    "CORS_ORIGINS=http://127.0.0.1:5173",
  ])("avisa si CORS_ORIGINS no admite el origen de la web: %j", (api) => {
    const warnings = warningsOf(WEB, api);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "CORS_ORIGINS in backend/.env does not include http://localhost:5173",
    );
  });

  it("usa el puerto de vite.config.ts", () => {
    const viteConfig = "export default { server: { port: 5200, strictPort: true } }";

    expect(warningsOf(WEB, API, { viteConfig })[0]).toContain("http://localhost:5200");
    expect(warningsOf(WEB, "CORS_ORIGINS=http://localhost:5200", { viteConfig })).toEqual([]);
  });

  it(".env.local manda sobre .env, como en Vite", () => {
    expect(warningsOf("VITE_API_URL=http://localhost:4000", API, { local: WEB })).toEqual([]);
  });

  it.each(["localhost:3000", "ftp://localhost", "nada"])(
    "avisa si no es una URL http: %s",
    (url) => {
      const warnings = warningsOf(`VITE_API_URL=${url}`, API);

      expect(warnings).toEqual([expect.stringContaining("is not an http(s) URL")]);
      expect(warnings[0]).not.toContain(url);
    },
  );
});

describe("doctor revisa la conexión entre la web y la API", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "start-stack-connection-"));
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it.each(["jwt", "firebase"])(
    "con %s: nada recién creado, y un aviso por variable si se estropean",
    async (auth) => {
      const flags = ["--auth", auth, "--frontend", "react-vite", "--no-install", "--no-git"];
      expect(await main(["create", "shop", "-y", ...flags], dependencies({ cwd }))).toBe(0);
      const project = join(cwd, "shop");
      const doctor = async () => {
        const ui = new FakeUi();
        const code = await main(["doctor"], dependencies({ cwd: project, ui }));
        return { code, warnings: ui.lines.filter((line) => line.startsWith("warn:frontend:")) };
      };
      const edit = (path: string, from: RegExp, to: string) => {
        const file = join(project, path);
        const text = readFileSync(file, "utf8");
        expect(text).toMatch(from);
        writeFileSync(file, text.replace(from, to));
      };

      expect((await doctor()).warnings).toEqual([]);

      edit("backend/.env", /^CORS_ORIGINS=.*$/m, "CORS_ORIGINS=");
      edit("frontend/.env", /^VITE_API_URL=.*$/m, "VITE_API_URL=http://localhost:9999");
      const { code, warnings } = await doctor();

      expect(code).toBe(0);
      expect(warnings).toHaveLength(2);
      expect(warnings.join()).toContain("VITE_API_URL in frontend/.env");
      expect(warnings.join()).toContain("CORS_ORIGINS in backend/.env");
    },
  );
});

describe("proxySecretWarnings", () => {
  const secret = generateSecret();
  const other = generateSecret();
  const of = (api: string | undefined, web?: string) =>
    proxySecretWarnings({
      api: { content: api, path: "backend/.env" },
      web: web === undefined ? undefined : { content: web, path: "frontend/.env" },
    });

  it("lo que genera el CLI vale: 32 bytes o más, y distinto cada vez", () => {
    expect(Buffer.from(secret, "base64url").length).toBeGreaterThanOrEqual(32);
    expect(secret).not.toBe(other);
    expect(of(`PROXY_SECRET=${secret}`, `PROXY_SECRET=${secret}`)).toEqual([]);
  });

  it("sin un frontend con servidor puede estar vacío", () => {
    expect(of("PROXY_SECRET=")).toEqual([]);
    expect(of("")).toEqual([]);
    expect(of(undefined, "PROXY_SECRET=")).toEqual([]);
  });

  it.each([
    ["corto", "PROXY_SECRET=corto", undefined, "backend/.env is too short"],
    ["vacío en la API", "PROXY_SECRET=", `PROXY_SECRET=${secret}`, "empty in backend/.env"],
    ["vacío en la web", `PROXY_SECRET=${secret}`, "PROXY_SECRET=", "empty in frontend/.env"],
    ["vacío en los dos", "", "", "empty in backend/.env"],
    ["distinto", `PROXY_SECRET=${secret}`, `PROXY_SECRET=${other}`, "is not the same"],
  ])("avisa si está %s, sin mostrar el valor", (_name, api, web, expected) => {
    const warnings = of(api, web);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(expected);
    for (const value of [secret, other, "corto"]) expect(warnings[0]).not.toContain(value);
  });
});

describe("PROXY_SECRET con NEXT_PUBLIC_", () => {
  const secret = generateSecret();

  it.each([
    ["el nombre", `NEXT_PUBLIC_PROXY_SECRET=${secret}`],
    [
      "el nombre, aunque el bueno también esté",
      `PROXY_SECRET=${secret}\nNEXT_PUBLIC_PROXY_SECRET=x`,
    ],
    ["el valor con otro nombre", `PROXY_SECRET=${secret}\nNEXT_PUBLIC_KEY=${secret}`],
  ])("avisa por %s, sin mostrar el valor", (_name, web) => {
    const [warning, ...rest] = proxySecretWarnings({
      api: { content: `PROXY_SECRET=${secret}`, path: "backend/.env" },
      web: { content: web, path: "frontend/.env.local" },
    });

    expect(rest).toEqual([]);
    expect(warning).toMatch(/^NEXT_PUBLIC_\w+ in frontend\/\.env\.local is public/);
    expect(warning).not.toContain(secret);
  });
});

describe("crear un proyecto sin Next.js", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "start-stack-secret-"));
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it.each([
    ["react-vite", "jwt"],
    ["react-vite", "firebase"],
    ["none", "jwt"],
    ["none", "firebase"],
  ])(
    "frontend %s con %s: PROXY_SECRET vacío en todas partes y sin .env.local",
    async (web, auth) => {
      const flags = ["--yes", "--no-install", "--no-git", "--no-database"];
      const code = await main(
        ["create", "shop", ...flags, "--frontend", web, "--auth", auth],
        dependencies({ cwd, ui: new FakeUi() }),
      );
      expect(code).toBe(0);

      const files = readdirSync(join(cwd, "shop"), { recursive: true, encoding: "utf8" });
      expect(files.filter((file) => file.endsWith(".env.local"))).toEqual([]);
      const envs = files.filter((file) => /(^|\/)\.env(\.example)?$/.test(file));
      expect(envs).toHaveLength(web === "none" ? 2 : 4);
      for (const file of envs) {
        const content = readFileSync(join(cwd, "shop", file), "utf8");
        expect(content).not.toMatch(/PROXY_SECRET=./);
        expect(content.includes("PROXY_SECRET=")).toBe(!file.startsWith("frontend"));
      }
    },
  );
});

describe("doctor y PROXY_SECRET", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "start-stack-secret-"));
  });
  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it("lee los .env de un proyecto con Next.js, y .env.local manda", async () => {
    const flags = [
      "--yes",
      "--no-install",
      "--no-git",
      "--no-database",
      "--frontend",
      "react-vite",
    ];
    expect(await main(["create", "shop", ...flags], dependencies({ cwd, ui: new FakeUi() }))).toBe(
      0,
    );
    const project = join(cwd, "shop");
    // Un frontend con servidor, a mano: el CLI todavía no lo genera.
    const manifest = JSON.parse(readFileSync(join(project, ".scaffold.json"), "utf8")) as {
      apps: object[];
    };
    manifest.apps.push({ name: "site", framework: "next", path: "site" });
    writeFileSync(join(project, ".scaffold.json"), JSON.stringify(manifest));
    mkdirSync(join(project, "site"));
    const env = join(project, "backend/.env");
    const secret = generateSecret();
    writeFileSync(
      env,
      readFileSync(env, "utf8").replace(/^PROXY_SECRET=.*$/m, `PROXY_SECRET=${secret}`),
    );
    const found = () => diagnose(project).filter(({ message }) => message.includes("PROXY_SECRET"));

    writeFileSync(join(project, "site/.env"), "PROXY_SECRET=\n");
    expect(found()).toMatchObject([{ level: "warning" }]);
    writeFileSync(join(project, "site/.env.local"), `PROXY_SECRET=${secret}\n`);
    expect(found()).toEqual([]);
  });
});
