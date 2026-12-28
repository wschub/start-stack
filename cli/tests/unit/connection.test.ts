import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { connectionWarnings } from "../../src/connection.ts";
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
