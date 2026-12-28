import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { processRunner } from "../../src/runner.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";
import { HOST, ownPort, type Service, startService } from "./stack.ts";

/**
 * La web y la API de un proyecto generado, hablándose en un navegador: la web compilada, la API con su Postgres y
 * Chrome entre las dos, cada una en su origen. Es lo que no ven los `verify` de cada carpeta, donde la otra parte
 * es simulada: CORS, credenciales y cookies.
 *
 * No se usa `page.route`: con él, Playwright contesta por su cuenta a los `OPTIONS` y taparía los fallos de CORS.
 */
const ADMIN = { email: "admin@example.com", password: "Clave-de-admin-01" };
const PERSON = { email: "ana@example.com", password: "Clave-de-ana-0001" };
const FIREBASE_PROJECT = "demo-e2e";
// Fija: es una herramienta de la prueba, que no llega a ningún proyecto generado.
const FIREBASE_TOOLS = "firebase-tools@16.0.1";

/** El mismo comprobador que usa la prueba manual contra un Firebase real. */
const CHECK_SESSION = fileURLToPath(
  new URL("../../scripts/check-session-cookie.ts", import.meta.url),
);

/** Hace que la API, que escucha en todas las interfaces, lo haga solo en HOST. */
const LOOPBACK = new URL("./loopback.ts", import.meta.url).href;

const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-browser-"));
let browser: Browser;

beforeAll(async () => {
  // El Chrome instalado (lo traen los runners de GitHub): no se descarga ninguno.
  browser = await chromium.launch({ channel: "chrome" });
});

afterAll(async () => {
  await browser?.close();
  rmSync(workspace, { recursive: true, force: true });
});

async function run(command: string, args: string[], cwd: string, env?: Record<string, string>) {
  const result = await processRunner.run(command, args, { cwd, ...(env ? { env } : {}) });
  expect(result.code, `${command} ${args.join(" ")}\n${result.output.slice(-3000)}`).toBe(0);
}

function setEnv(path: string, values: Record<string, string>): void {
  let text = readFileSync(path, "utf8");
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`^${name}=.*$`, "m");
    text = line.test(text)
      ? text.replace(line, () => `${name}=${value}`)
      : `${text}\n${name}=${value}\n`;
  }
  writeFileSync(path, text);
}

const responds = (url: string, text: string) => async () =>
  (await (await fetch(url)).text()).includes(text);

async function startEmulator(): Promise<Service & { url: string }> {
  const dir = join(workspace, "emulator");
  mkdirSync(dir);
  writeFileSync(join(dir, "package.json"), "{}");
  await run("npm", ["install", FIREBASE_TOOLS, "--ignore-scripts", "--no-audit", "--no-fund"], dir);
  const [auth, hub, logging] = [await ownPort(), await ownPort(), await ownPort()];
  const emulators = {
    auth: { host: HOST, port: auth },
    hub: { host: HOST, port: hub },
    logging: { host: HOST, port: logging },
    ui: { enabled: false },
  };
  writeFileSync(join(dir, "firebase.json"), JSON.stringify({ emulators }));
  const url = `http://${HOST}:${auth}`;
  const service = await startService(
    [
      "node_modules/.bin/firebase",
      "emulators:start",
      "--only",
      "auth",
      "--project",
      FIREBASE_PROJECT,
    ],
    {
      cwd: dir,
      env: { CI: "true" },
      listening: "All emulators ready",
      ready: responds(url, "authEmulator"),
    },
  );
  return { ...service, url };
}

describe.each(["jwt", "firebase"] as const)("web y API en el navegador: %s", (auth) => {
  const name = `e2e-browser-${auth}`;
  const project = join(workspace, name);
  const services: Service[] = [];
  let emulator: string | undefined;
  let api: string;
  let web: string;
  let context: BrowserContext;
  let page: Page;
  /** Lo que el navegador bloqueó o no pudo pedir, y adónde llamó. */
  const failures: string[] = [];
  const hosts = new Set<string>();
  /** Respuestas de la API: si algo falla, dicen hasta dónde se llegó. */
  const responses: string[] = [];
  let broken = false;

  beforeAll(async () => {
    const ui = new FakeUi();
    const flags = ["--auth", auth, "--frontend", "react-vite", "--no-git"];
    const code = await main(["create", name, "--yes", ...flags], {
      prompter: new ScriptedPrompter([]),
      ui,
      runner: processRunner,
      cwd: workspace,
      cliVersion: "0.0.0-e2e",
      // Postgres también en un puerto propio.
      findFreePort: ownPort,
    });
    expect(code, ui.lines.join("\n")).toBe(0);

    const [apiPort, webPort] = [await ownPort(), await ownPort()];
    api = `http://${HOST}:${apiPort}`;
    web = `http://${HOST}:${webPort}`;
    const backend = join(project, "backend");
    const frontend = join(project, "frontend");
    setEnv(join(backend, ".env"), {
      PORT: String(apiPort),
      CORS_ORIGINS: web,
      PUBLIC_REGISTRATION: "true",
    });
    setEnv(join(frontend, ".env"), { VITE_API_URL: api });
    if (auth === "firebase") {
      const service = await startEmulator();
      services.push(service);
      emulator = service.url;
      // Una clave desechable: contra el emulador no abre nada.
      const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      setEnv(join(backend, ".env"), {
        FIREBASE_PROJECT_ID: FIREBASE_PROJECT,
        FIREBASE_CLIENT_EMAIL: `e2e@${FIREBASE_PROJECT}.iam.gserviceaccount.com`,
        FIREBASE_PRIVATE_KEY: JSON.stringify(privateKey.export({ type: "pkcs8", format: "pem" })),
        FIREBASE_REQUIRE_EMAIL_VERIFIED: "true",
        // La web de React no la usa: todo el recorrido demuestra que el Bearer sigue igual con ella encendida.
        SESSION_COOKIE_ENABLED: "true",
        FIREBASE_AUTH_EMULATOR_HOST: new URL(emulator).host,
      });
      setEnv(join(frontend, ".env"), {
        VITE_FIREBASE_API_KEY: "e2e",
        VITE_FIREBASE_AUTH_DOMAIN: `${FIREBASE_PROJECT}.firebaseapp.com`,
        VITE_FIREBASE_PROJECT_ID: FIREBASE_PROJECT,
      });
    }
    const person = ["--email", ADMIN.email, "--first-name", "Ada", "--last-name", "Admin"];
    await run("npm", ["run", "admin:create", "--", ...person], backend, {
      ADMIN_PASSWORD: ADMIN.password,
    });
    await run("npm", ["run", "build"], frontend);

    services.push(
      await startService(
        ["node", "--env-file=.env", "--import", "tsx", "--import", LOOPBACK, "src/main.ts"],
        {
          cwd: backend,
          listening: "API listening",
          ready: responds(`${api}/health/ready`, '"ready"'),
        },
      ),
      await startService(
        [
          "node_modules/.bin/vite",
          "preview",
          "--port",
          String(webPort),
          "--strictPort",
          "--host",
          HOST,
        ],
        // El título lleva el nombre del proyecto: es la web de esta prueba, y no otra.
        { cwd: frontend, listening: "Local", ready: responds(web, `<title>${name}-web</title>`) },
      ),
    );

    // El idioma del perfil (español por defecto) manda al entrar: así no cambia a mitad del recorrido.
    context = await browser.newContext({ locale: "es" });
    if (emulator !== undefined) {
      // El SDK llama a Google con `fetch`; aquí, al emulador. Lo que va a la API no se toca.
      await context.addInitScript(`{
        const original = window.fetch;
        const google = /^https:\\/\\/(identitytoolkit|securetoken)\\.googleapis\\.com/;
        window.fetch = (input, init) =>
          original(typeof input === "string" ? input.replace(google, ${JSON.stringify(emulator)} + "/$1.googleapis.com") : input, init);
      }`);
    }
    context.on("request", (request) => hosts.add(new URL(request.url()).hostname));
    context.on("console", (message) => {
      if (/CORS|blocked/i.test(message.text())) failures.push(message.text());
    });
    context.on("response", (response) => {
      const { origin, pathname } = new URL(response.url());
      if (origin === api) {
        responses.push(`${response.request().method()} ${pathname} ${response.status()}`);
      }
    });
    context.setDefaultTimeout(15_000);
    page = await context.newPage();
  });

  // Cada paso parte de donde quedó el anterior: tras un fallo, los demás no dirían nada nuevo.
  beforeEach((test) => {
    if (broken) test.skip("falló un paso anterior");
  });

  afterEach(async ({ task }) => {
    if (task.result?.state !== "fail") return;
    broken = true;
    const text = await page.locator("body").innerText();
    console.error([page.url(), text, ...failures, ...responses.slice(-15)].join("\n"));
  });

  afterAll(async () => {
    await context?.close();
    for (const service of services.reverse()) await service.stop();
    // Solo lo de este proyecto: su contenedor, su red y su volumen.
    await processRunner.run(
      "docker",
      ["compose", "--env-file", "backend/.env", "down", "--volumes"],
      {
        cwd: project,
      },
    );
  });

  const button = (label: string, on = page) => on.getByRole("button", { name: label, exact: true });
  const field = (label: string) => page.getByLabel(label, { exact: true });
  const see = (text: string, on = page) => on.getByText(text).first().waitFor();

  async function signIn(email: string, password: string) {
    await page.goto(`${web}/login`);
    await field("Correo electrónico").fill(email);
    await field("Contraseña").fill(password);
    await button("Entrar").click();
  }

  async function signOut(on = page) {
    await on.getByRole("button", { name: "Menú de usuario" }).click();
    await on.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    await button("Entrar", on).waitFor();
  }

  it("una contraseña equivocada se explica, y no abre sesión", async () => {
    await signIn(ADMIN.email, "otra-clave-larga");

    await see("Correo o contraseña incorrectos.");
  });

  it("entra y la API responde a la web desde otro origen", async () => {
    const me = page.waitForResponse(
      (response) => response.url() === `${api}/auth/me` && response.request().method() === "GET",
    );
    await signIn(ADMIN.email, ADMIN.password);
    await see("Usuarios totales");

    const headers = await (await me).allHeaders();
    expect(new URL(api).origin).not.toBe(web);
    expect(headers["access-control-allow-origin"]).toBe(web);
    // Solo JWT usa cookies, así que solo su API admite credenciales.
    expect(headers["access-control-allow-credentials"]).toBe(auth === "jwt" ? "true" : undefined);
    const cookies = await context.cookies(`${api}/auth/refresh`);
    if (auth === "jwt") {
      expect(cookies).toMatchObject([
        { name: "refresh_token", httpOnly: true, sameSite: "Strict", path: "/auth" },
      ]);
    } else {
      expect(cookies).toEqual([]);
    }
  });

  it("la sesión sobrevive a recargar y a otra pestaña", async () => {
    await page.goto(`${web}/users`);
    await page.getByRole("cell", { name: ADMIN.email }).waitFor();

    const other = await context.newPage();
    await other.goto(web);
    await see("Usuarios totales", other);
    await other.close();
  });

  it("escribe en la API: da de alta a otra persona", async () => {
    await page.goto(`${web}/users`);
    await button("Nuevo usuario").click();
    await field("Correo electrónico").fill("nueva@example.com");
    await field("Nombre").fill("Nora");
    await field("Apellido").fill("Nueva");
    if (auth === "jwt") await field("Contraseña inicial").fill("Clave-inicial-01");
    await button("Crear").click();
    if (auth === "firebase") {
      expect(await field("Enlace para elegir la contraseña").inputValue()).toContain("oobCode=");
      await button("Hecho").click();
    }

    await page.getByRole("cell", { name: "nueva@example.com" }).waitFor();
  });

  it("al cerrar sesión en una pestaña, la otra tampoco la conserva", async () => {
    const other = await context.newPage();
    await other.goto(web);
    await see("Usuarios totales", other);

    await signOut(other);
    await other.close();
    await page.goto(`${web}/users`);

    await button("Entrar").waitFor();
    expect(await context.cookies(`${api}/auth/refresh`)).toEqual([]);
  });

  it("una persona se registra y entra", async () => {
    await page.goto(`${web}/register`);
    await field("Nombre").fill("Ana");
    await field("Apellido").fill("Prueba");
    await field("Correo electrónico").fill(PERSON.email);
    await field("Contraseña").fill(PERSON.password);
    await button("Crear cuenta").click();
    if (emulator !== undefined) {
      await see("Verifica tu correo");
      // El correo que habría llegado: el emulador lo guarda.
      const sent = await fetch(`${emulator}/emulator/v1/projects/${FIREBASE_PROJECT}/oobCodes`);
      const { oobCodes } = (await sent.json()) as {
        oobCodes: { email: string; oobLink: string }[];
      };
      const link = oobCodes.findLast(({ email }) => email === PERSON.email)?.oobLink ?? "";
      expect((await fetch(link)).status).toBe(200);
      await button("Ya lo verifiqué").click();
    }
    await see("Cuenta creada. Inicia sesión para continuar.");

    await signIn(PERSON.email, PERSON.password);
    await see("Tu cuenta aún no tiene permisos");
    await signOut();
  });

  it.runIf(auth === "firebase")(
    "la cookie de sesión se crea, identifica y se revoca en el emulador de Firebase",
    async () => {
      await run("node", [CHECK_SESSION, "--project", project], project, {
        CHECK_EMAIL: ADMIN.email,
        CHECK_PASSWORD: ADMIN.password,
      });
    },
  );

  it("el navegador no bloqueó nada ni llamó fuera de esta máquina", () => {
    expect(failures).toEqual([]);
    expect([...hosts].filter((host) => host !== HOST)).toEqual([]);
  });
});
