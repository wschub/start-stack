import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { main } from "../../src/cli.ts";
import { processRunner } from "../../src/runner.ts";
import { FakeUi, ScriptedPrompter } from "../unit/helpers.ts";
import {
  FIREBASE_PROJECT,
  firebaseApiEnv,
  LOOPBACK,
  redirectGoogle,
  responds,
  run,
  setEnv,
  startEmulator,
} from "./browser-tools.ts";
import { HOST, ownPort, type Service, startService } from "./stack.ts";

/**
 * next-mockup en un Chrome real, contra la API de un proyecto generado, su Postgres y el emulador de Firebase.
 *
 * Límite: el emulador emite cookies sin firmar, así que aquí no se demuestra que una firma falsa se rechace. Eso solo se
 * comprueba contra un Firebase real (docs/es/prueba-firebase.md).
 */
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const ANA = { email: "ana@example.com", password: "Clave-de-ana-0001", name: "Ana Prueba" };
const BOB = { email: "bob@example.com", password: "Clave-de-bob-0001", name: "Bob Prueba" };
/** Se registra ella misma; después cambia de contraseña. */
const EVA = { email: "eva@example.com", password: "Clave-de-eva-0001", name: "Evangelina" };
const EVA_NEW = { ...EVA, password: "Clave-nueva-de-eva-0002" };
const PROXY_SECRET = randomBytes(48).toString("base64url");

const workspace = mkdtempSync(join(tmpdir(), "start-stack-e2e-next-"));
const project = join(workspace, "e2e-next-api");
const next = join(workspace, "next-mockup");
const services: Service[] = [];
let web: string;
let api: string;
let emulator: string;
let webService: Service;
let apiService: Service;
let browser: Browser;
let context: BrowserContext;
let page: Page;
/** Todo lo que la web mandó al navegador, y los ID tokens y cookies que circularon. */
const received: { url: string; headers: string; body: string }[] = [];
const credentials = new Set<string>();
const hosts = new Set<string>();
let reading: Promise<void>[] = [];
let broken = false;

function watch(target: BrowserContext): void {
  target.setDefaultTimeout(15_000);
  target.on("request", (request) => {
    hosts.add(new URL(request.url()).hostname);
    const bearer = /^Bearer (.+)$/.exec(request.headers()["authorization"] ?? "")?.[1];
    if (bearer) credentials.add(bearer);
  });
  target.on("response", (response) => {
    if (new URL(response.url()).origin !== web) return;
    reading.push(
      (async () => {
        const headers = await response.allHeaders();
        const cookie = /__session=([^;]+)/.exec(headers["set-cookie"] ?? "")?.[1];
        if (cookie) credentials.add(cookie);
        delete headers["set-cookie"];
        // Una redirección, o una página que ya se dejó, no tienen cuerpo que leer.
        const body = await response.text().catch(() => "");
        received.push({ url: response.url(), headers: JSON.stringify(headers), body });
      })().catch(() => undefined),
    );
  });
}

async function newContext(): Promise<BrowserContext> {
  const created = await browser.newContext({ locale: "es" });
  await created.addInitScript(redirectGoogle(emulator));
  watch(created);
  return created;
}

beforeAll(async () => {
  const [apiPort, webPort] = [await ownPort(), await ownPort()];
  api = `http://${HOST}:${apiPort}`;
  web = `http://${HOST}:${webPort}`;

  const createApi = async () => {
    const ui = new FakeUi();
    const flags = ["--auth", "firebase", "--frontend", "none", "--no-git"];
    const code = await main(["create", "e2e-next-api", "--yes", ...flags], {
      prompter: new ScriptedPrompter([]),
      ui,
      runner: processRunner,
      cwd: workspace,
      cliVersion: "0.0.0-e2e",
      findFreePort: ownPort,
    });
    expect(code, ui.lines.join("\n")).toBe(0);
  };
  // Una copia limpia, con sus propias dependencias: la carpeta del repositorio no se toca.
  const buildWeb = async () => {
    const listed = execFileSync("git", ["ls-files", "-coz", "--exclude-standard", "next-mockup"], {
      cwd: REPO,
      encoding: "utf8",
    });
    for (const file of listed.split("\0").filter(Boolean)) {
      cpSync(join(REPO, file), join(workspace, file), { recursive: true });
    }
    await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], next);
    await run("npm", ["run", "build"], next, {
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_ENV: "production",
    });
  };
  const [service] = await Promise.all([startEmulator(workspace), createApi(), buildWeb()]);
  services.push(service);
  emulator = service.url;

  setEnv(join(project, ".env"), {
    ...firebaseApiEnv(emulator),
    PORT: String(apiPort),
    CORS_ORIGINS: web,
    SESSION_COOKIE_ENABLED: "true",
    PUBLIC_REGISTRATION: "true",
    FIREBASE_REQUIRE_EMAIL_VERIFIED: "true",
    PROXY_SECRET,
  });
  // Después de compilar: la misma compilación sirve para cualquier entorno.
  writeFileSync(
    join(next, ".env.local"),
    Object.entries({
      API_URL: api,
      APP_ORIGIN: web,
      CLIENT_IP_HOPS: "1",
      PROXY_SECRET,
      FIREBASE_WEB_API_KEY: "e2e",
      FIREBASE_WEB_AUTH_DOMAIN: `${FIREBASE_PROJECT}.firebaseapp.com`,
      FIREBASE_WEB_PROJECT_ID: FIREBASE_PROJECT,
    })
      .map(([name, value]) => `${name}=${value}\n`)
      .join(""),
  );
  for (const { email, password, name } of [ANA, BOB]) {
    const [first = "", last = ""] = name.split(" ");
    await run(
      "npm",
      ["run", "admin:create", "--", "--email", email, "--first-name", first, "--last-name", last],
      project,
      { ADMIN_PASSWORD: password },
    );
  }

  apiService = await startService(
    ["node", "--env-file=.env", "--import", "tsx", "--import", LOOPBACK, "src/main.ts"],
    {
      cwd: project,
      listening: "API listening",
      ready: responds(`${api}/health/ready`, '"ready"'),
    },
  );
  webService = await startService(
    ["node_modules/.bin/next", "start", "-H", HOST, "-p", String(webPort)],
    {
      cwd: next,
      // Vitest pone NODE_ENV=test, y con él Next.js no lee .env.local.
      env: { NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production" },
      listening: "Ready in",
      ready: responds(`${web}/login`, "<title>next-mockup</title>"),
    },
  );
  services.push(apiService, webService);

  browser = await chromium.launch({ channel: "chrome" });
  context = await newContext();
  page = await context.newPage();
});

afterAll(async () => {
  await browser?.close();
  for (const service of services.reverse()) await service.stop();
  // Solo lo de este proyecto: su contenedor, su red y su volumen.
  await processRunner.run("docker", ["compose", "down", "--volumes"], { cwd: project });
  rmSync(workspace, { recursive: true, force: true });
});

// Cada paso parte de donde quedó el anterior: tras un fallo, los demás no dirían nada nuevo.
beforeEach((test) => {
  if (broken) test.skip("falló un paso anterior");
});

afterEach(async ({ task }) => {
  if (task.result?.state !== "fail") return;
  broken = true;
  const text = await page?.locator("body").innerText();
  console.error([page?.url(), text, webService?.output().slice(-2000)].join("\n"));
});

const button = (label: string, on = page) => on.getByRole("button", { name: label, exact: true });
const menu = (on = page) => on.getByRole("button", { name: "Menú de usuario" });

async function fill(person: { email: string; password: string }, on = page) {
  await on.getByLabel("Correo electrónico", { exact: true }).fill(person.email);
  await on.getByLabel("Contraseña", { exact: true }).fill(person.password);
  await button("Entrar", on).click();
}

/** Espera a que la página sea de esta persona, y comprueba que no quede nada de la otra. */
async function belongsTo(person: { email: string }, on = page) {
  await menu(on).getByText(person.email).waitFor();
  const other = person === ANA ? BOB : ANA;
  expect(await on.content()).not.toContain(other.email);
}

async function signOut(on = page) {
  await menu(on).click();
  await on.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await button("Entrar", on).waitFor();
}

const sessionCookie = async (from = context) =>
  (await from.cookies(web)).find(({ name }) => name === "__session");

/** Todo lo que JavaScript puede leer de lo guardado en el navegador. */
const storedData = (on = page) =>
  on.evaluate(async () => ({
    cookie: document.cookie,
    local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage),
    databases: JSON.stringify(
      await Promise.all(
        (await indexedDB.databases()).map(
          ({ name = "" }) =>
            new Promise((resolve, reject) => {
              const opening = indexedDB.open(name);
              opening.onerror = () => reject(new Error(name));
              opening.onsuccess = () => {
                const db = opening.result;
                const stores = [...db.objectStoreNames];
                const all = stores.map(
                  (store) =>
                    new Promise((done) => {
                      const query = db.transaction(store).objectStore(store).getAll();
                      query.onsuccess = () => done(query.result);
                    }),
                );
                void Promise.all(all).then((rows) => {
                  db.close();
                  resolve({ name, rows });
                });
              };
            }),
        ),
      ),
    ),
  }));

/** El último enlace que Firebase habría mandado a ese correo: el emulador lo guarda. */
async function sentLink(email: string, type: "VERIFY_EMAIL" | "PASSWORD_RESET") {
  const response = await fetch(`${emulator}/emulator/v1/projects/${FIREBASE_PROJECT}/oobCodes`);
  const { oobCodes } = (await response.json()) as {
    oobCodes: { email: string; requestType: string; oobLink: string }[];
  };
  return oobCodes.findLast((sent) => sent.email === email && sent.requestType === type)?.oobLink;
}

async function replaceCookie(value: string) {
  await context.clearCookies({ name: "__session" });
  await context.addCookies([
    { name: "__session", value, url: web, httpOnly: true, sameSite: "Lax" },
  ]);
}

describe("next-mockup en el navegador, con Firebase", () => {
  it("sin sesión, una página protegida lleva a la entrada", async () => {
    await page.goto(`${web}/profile`);

    await button("Entrar").waitFor();
    expect(page.url()).toBe(`${web}/login?from=%2Fprofile`);
  });

  it("una contraseña equivocada se explica, y no abre sesión", async () => {
    await fill({ ...ANA, password: "otra-clave-larga" });

    await page.getByText("Correo o contraseña incorrectos.").waitFor();
    expect(await sessionCookie()).toBeUndefined();
  });

  it("entra, vuelve a la página que pidió y no deja credenciales al alcance de JavaScript", async () => {
    await fill(ANA);
    await belongsTo(ANA);

    expect(page.url()).toBe(`${web}/profile`);
    expect(await sessionCookie()).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    const stored = await storedData();
    expect(stored.cookie).not.toContain("__session");
    expect(stored.local + stored.session).not.toMatch(/eyJ|firebase/i);
    // El SDK deja una base con estadísticas de uso (fechas y versión); la de las sesiones no existe.
    expect(stored.databases).toContain("firebase-heartbeat-database");
    expect(stored.databases).not.toMatch(/eyJ|firebaseLocalStorage|ana@example/);
  });

  it("la sesión sobrevive a recargar, y los datos salen de la API", async () => {
    await page.goto(web);
    await page.reload();
    await belongsTo(ANA);

    const users = page.getByTestId("kpi").filter({ hasText: "Usuarios totales" });
    await users.getByText("2", { exact: true }).waitFor();
  });

  it("cambiar de idioma cambia también lo que pinta el servidor", async () => {
    await button("Idioma").click();
    await page.getByRole("menuitemradio", { name: "English" }).click();
    await page.getByText("Total users").waitFor();
    await button("Language").click();
    await page.getByRole("menuitemradio", { name: "Español" }).click();
    await page.getByText("Usuarios totales").waitFor();
  });

  it("una petición de otro sitio, sin origen o con Host falsificado no cierra la sesión", async () => {
    const cookie = `__session=${(await sessionCookie())?.value}`;
    const headers = { cookie, "x-csrf-protection": "1" };
    const origins: Record<string, string>[] = [
      { origin: "https://evil.com" },
      { origin: "null" },
      {},
    ];
    for (const extra of origins) {
      const response = await fetch(`${web}/api/auth/logout`, {
        method: "POST",
        headers: { ...headers, ...extra, "x-forwarded-host": "evil.com" },
      });
      expect(response.status).toBe(403);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    // Y desde un navegador: un formulario de otro origen, que no necesita permiso para enviarse.
    const other = await context.newPage();
    await other.setContent(`<form method="post" action="${web}/api/auth/logout"></form>`);
    const answer = other.waitForResponse(`${web}/api/auth/logout`);
    await other.evaluate(() => document.forms[0]?.submit());
    expect((await answer).status()).toBe(403);
    await other.close();

    await page.reload();
    await belongsTo(ANA);
  });

  it("otra persona en la misma ventana no ve nada de la anterior, tampoco con «atrás»", async () => {
    await menu().click();
    await page.getByRole("menuitem", { name: "Perfil" }).click();
    await page.waitForURL(`${web}/profile`);
    await signOut();
    expect(await sessionCookie()).toBeUndefined();

    await page.goBack();
    await button("Entrar").waitFor();
    expect(await page.content()).not.toContain(ANA.email);

    await page.goto(`${web}/login`);
    await fill(BOB);
    await belongsTo(BOB);
    // Navegación del router, sin recargar: inicio → perfil → inicio → atrás.
    await page.evaluate(() => Object.assign(window, { sameDocument: true }));
    await menu().click();
    await page.getByRole("menuitem", { name: "Perfil" }).click();
    await page.waitForURL(`${web}/profile`);
    await belongsTo(BOB);
    await page.getByRole("link", { name: "Panel" }).click();
    await page.waitForURL(`${web}/`);
    await belongsTo(BOB);
    await page.goBack();
    await page.waitForURL(`${web}/profile`);
    await belongsTo(BOB);
    expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
  });

  it("si en otra pestaña entra otra persona, esta también cambia", async () => {
    const other = await context.newPage();
    await other.goto(web);
    await belongsTo(BOB, other);
    await signOut(other);
    await button("Entrar").waitFor();

    await other.goto(`${web}/login`);
    await fill(ANA, other);
    await belongsTo(ANA, other);
    await belongsTo(ANA);
    await other.close();
  });

  it("dos personas a la vez, cada una en su navegador, no se mezclan", async () => {
    const second = await newContext();
    const theirs = await second.newPage();
    await theirs.goto(`${web}/login`);
    await fill(BOB, theirs);
    await belongsTo(BOB, theirs);
    for (const path of ["/", "/profile", "/", "/profile"]) {
      await Promise.all([page.goto(web + path), theirs.goto(web + path)]);
      await Promise.all([belongsTo(ANA), belongsTo(BOB, theirs)]);
    }

    // Se desactiva a Bob desde la API, con su sesión abierta.
    const signIn = await fetch(
      `${emulator}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...ANA, returnSecureToken: true }),
      },
    );
    const { idToken } = (await signIn.json()) as { idToken: string };
    const headers = { authorization: `Bearer ${idToken}`, "content-type": "application/json" };
    const list = (await (await fetch(`${api}/users?q=bob`, { headers })).json()) as {
      data: { publicId: string }[];
    };
    const changed = await fetch(`${api}/users/${list.data[0]?.publicId}/status`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "INACTIVE" }),
    });
    expect(changed.status).toBe(200);

    await theirs.getByRole("link", { name: "Panel" }).click();
    await button("Entrar", theirs).waitFor();
    // La sesión terminó navegando, sin recargar: la entrada se recarga sola y no queda nada, tampoco con «atrás».
    const leftovers = () => theirs.content().catch(() => BOB.email);
    await expect.poll(leftovers).not.toContain(BOB.email);
    await theirs.goBack();
    await button("Entrar", theirs).waitFor();
    expect(await theirs.content()).not.toContain(BOB.email);
    await second.close();
    await page.reload();
    await belongsTo(ANA);
  });

  it("una cookie caducada, de otro proyecto, cortada o inventada lleva a la entrada, sin bucle", async () => {
    const valid = (await sessionCookie())?.value ?? "";
    // El emulador no firma: se puede fabricar una de verdad caducada cambiando sus fechas.
    const [header = "", payload = "", signature = ""] = valid.split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as object;
    const past = Math.floor(Date.now() / 1000) - 3600;
    const forge = (changes: object) =>
      `${header}.${Buffer.from(JSON.stringify({ ...claims, ...changes })).toString("base64url")}.${signature}`;
    for (const value of [
      forge({ iat: past - 60, exp: past }),
      // Lo que pasa en localhost con dos proyectos: las cookies no distinguen puertos.
      forge({ aud: "otro", iss: "https://session.firebase.google.com/otro" }),
      // Con forma de JWT, pero con el contenido a medias.
      `${header}.${payload.slice(0, -8)}.${signature}`,
      "no-es-un-token",
    ]) {
      await replaceCookie(value);
      await page.goto(`${web}/profile`);
      await page.getByText("Tu sesión ha terminado").waitFor();
      expect(page.url()).toBe(`${web}/login?from=%2Fprofile`);
    }
    await replaceCookie(valid);
    await page.goto(`${web}/profile`);
    await belongsTo(ANA);
  });

  it("falsificar la IP no evade el límite de intentos, y cada persona tiene el suyo", async () => {
    const attempt = async (real: string, i: number) =>
      (
        await fetch(`${web}/api/auth/session`, {
          method: "POST",
          headers: {
            origin: web,
            "x-csrf-protection": "1",
            authorization: "Bearer token.que.falla",
            "x-forwarded-for": `6.6.6.${i}, ${real}`,
            "x-client-ip": `6.6.7.${i}`,
          },
        })
      ).status;
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) statuses.push(await attempt("203.0.113.1", i));

    expect(statuses).toEqual([...Array<number>(30).fill(401), 429]);
    expect(await attempt("203.0.113.2", 0)).toBe(401);
  });

  it("una persona se registra: verifica el correo, y mientras espera no queda ninguna credencial", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    const password = () => tab.getByLabel("Contraseña", { exact: true });
    await tab.goto(`${web}/login`);
    await tab.getByRole("link", { name: "Crea una" }).click();
    await tab.getByLabel("Nombre", { exact: true }).fill(EVA.name);
    await tab.getByLabel("Apellido", { exact: true }).fill("Prueba");
    await tab.getByLabel("Correo electrónico", { exact: true }).fill(EVA.email);
    await password().fill(EVA.password);
    await button("Crear cuenta", tab).click();
    await tab.getByText("Verifica tu correo").waitFor();

    expect(await password().inputValue()).toBe("");
    const stored = JSON.stringify(await storedData(tab));
    expect(stored).not.toMatch(/eyJ|firebaseLocalStorage|eva@example/);
    expect(stored).not.toContain(EVA.password);

    // Todavía no lo ha verificado.
    await password().fill(EVA.password);
    await button("Ya lo verifiqué", tab).click();
    await tab.getByText("El correo aún no está verificado").waitFor();
    await password().fill(EVA.password);
    await button("Reenviar correo", tab).click();
    await tab.getByText("Correo enviado de nuevo.").waitFor();

    const link = await sentLink(EVA.email, "VERIFY_EMAIL");
    expect((await fetch(link ?? "")).status).toBe(200);
    await password().fill(EVA.password);
    await button("Ya lo verifiqué", tab).click();
    await tab.getByText("Cuenta creada. Inicia sesión para continuar.").waitFor();
    // Registrarse no abre sesión.
    expect(await sessionCookie(theirs)).toBeUndefined();

    await tab.getByRole("link", { name: "Inicia sesión" }).click();
    await fill(EVA, tab);
    await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    expect(await sessionCookie(theirs)).toMatchObject({ httpOnly: true });
    await signOut(tab);
    await theirs.close();
  });

  it("recupera la contraseña, y la respuesta no dice si la cuenta existe", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    for (const email of ["nadie@example.com", EVA.email]) {
      await tab.goto(`${web}/login`);
      await tab.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
      // La entrada tiene un campo con el mismo nombre.
      await tab.getByText("Recupera tu contraseña").waitFor();
      await tab.getByLabel("Correo electrónico", { exact: true }).fill(email);
      await button("Enviar instrucciones", tab).click();
      await tab.getByText("Si existe una cuenta con ese correo").waitFor();
    }
    expect(await sentLink("nadie@example.com", "PASSWORD_RESET")).toBeUndefined();

    // La página para elegirla es de Firebase; en el emulador basta con este parámetro.
    const link = await sentLink(EVA.email, "PASSWORD_RESET");
    const chosen = await fetch(`${link}&newPassword=${encodeURIComponent(EVA_NEW.password)}`);
    expect(chosen.status).toBe(200);

    await tab.goto(`${web}/login`);
    await fill(EVA, tab);
    await tab.getByText("Correo o contraseña incorrectos.").waitFor();
    await fill(EVA_NEW, tab);
    await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    await theirs.close();
  });

  it("con el registro cerrado no se ofrece, y la API lo rechaza aunque se llame a mano", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    const person = { email: "tarde@example.com", password: "Clave-de-tarde-001" };
    const google = `${emulator}/identitytoolkit.googleapis.com/v1/accounts`;
    const token = async (action: string, body: object) => {
      const response = await fetch(`${google}:${action}?key=e2e`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, returnSecureToken: true }),
      });
      return ((await response.json()) as { idToken: string }).idToken;
    };
    const setting = async (method: string, body?: object) => {
      const response = await fetch(`${api}/settings/public_registration`, {
        method,
        headers: {
          authorization: `Bearer ${await token("signInWithPassword", ANA)}`,
          "content-type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      expect(response.status).toBe(200);
    };
    await setting("PATCH", { value: false });

    await tab.goto(`${web}/register`);
    await button("Entrar", tab).waitFor();
    expect(tab.url()).toBe(`${web}/login`);
    expect(await tab.getByRole("link", { name: "Crea una" }).count()).toBe(0);
    const answer = await fetch(`${web}/api/auth/register`, {
      method: "POST",
      headers: {
        origin: web,
        "x-csrf-protection": "1",
        "content-type": "application/json",
        authorization: `Bearer ${await token("signUp", person)}`,
      },
      body: JSON.stringify({ firstName: "Tarde", lastName: "Prueba" }),
    });
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ code: "REGISTRATION_DISABLED" });

    await setting("DELETE");
    await theirs.close();
  });

  it("los secretos no llegan al navegador ni a los registros", async () => {
    await signOut();
    await Promise.all(reading);
    reading = [];
    const scripts = received.filter(({ url }) => url.includes("/_next/static/"));
    // Testigos: se guardó el JavaScript de la web, y hubo credenciales que buscar.
    expect(scripts.some(({ body }) => body.includes("/api/auth/session"))).toBe(true);
    expect(credentials.size).toBeGreaterThanOrEqual(4);

    for (const { url, headers, body } of received) {
      for (const secret of [PROXY_SECRET, api, ...credentials]) {
        expect(headers.includes(secret) || body.includes(secret), url).toBe(false);
      }
    }
    for (const service of [webService, apiService]) {
      const passwords = [ANA, EVA, EVA_NEW].map(({ password }) => password);
      for (const secret of [PROXY_SECRET, EVA.name, ...passwords, ...credentials]) {
        expect(service.output().includes(secret)).toBe(false);
      }
    }
  });

  it("el navegador no llamó fuera de esta máquina", () => {
    expect([...hosts].filter((host) => host !== HOST)).toEqual([]);
  });
});
