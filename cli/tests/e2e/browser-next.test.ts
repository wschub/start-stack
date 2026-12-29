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
  routeGoogle,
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
/** La crea Ana. */
const NEW = { email: "nadia@example.com", password: "Clave-de-nadia-0001" };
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
/** Lo que bloqueó la CSP. */
const violations: string[] = [];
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
  await routeGoogle(created, emulator);
  // Cada bloqueo de la CSP, en cualquier página y desde el primer momento.
  await created.exposeBinding("cspViolation", (_source, violation: string) => {
    violations.push(violation);
  });
  await created.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const { cspViolation } = window as unknown as { cspViolation: (text: string) => void };
      cspViolation(
        `${location.pathname}: ${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile} ${event.sample}`,
      );
    });
  });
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
      // En producción no hace nada: el navegador sigue pidiendo la dirección de Google.
      FIREBASE_AUTH_EMULATOR_HOST: new URL(emulator).host,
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

/** Una celda de la tabla con ese texto exacto. */
const cell = (text: string) => page.getByRole("cell", { name: text, exact: true });

async function actions(row: string) {
  await page.getByRole("row").filter({ hasText: row }).getByRole("button").last().click();
}

async function edit(email: string) {
  await actions(email);
  await page.getByRole("menuitem", { name: "Editar" }).click();
  await page.getByRole("dialog").waitFor();
}

/** El identificador de esa persona o de ese rol, preguntado a la API como Ana. */
async function idOf(list: "users" | "roles", text: string): Promise<string> {
  const signIn = await fetch(
    `${emulator}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...ANA, returnSecureToken: true }),
    },
  );
  const { idToken } = (await signIn.json()) as { idToken: string };
  const response = await fetch(`${api}/${list}?q=${encodeURIComponent(text)}`, {
    headers: { authorization: `Bearer ${idToken}` },
  });
  const { data } = (await response.json()) as { data: { publicId: string }[] };
  return data[0]?.publicId ?? "";
}

async function signOut(on = page) {
  await menu(on).click();
  await on.getByRole("menuitem", { name: "Cerrar sesión", exact: true }).click();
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

  it("la tabla de usuarios busca y ordena en el servidor, con todo en la dirección", async () => {
    await page.goto(web);
    await page.getByRole("link", { name: "Usuarios" }).click();
    for (const { email } of [ANA, BOB, EVA]) await cell(email).waitFor();

    await page.getByRole("searchbox").fill("eva");
    await page.waitForURL(`${web}/users?q=eva`);
    await cell(BOB.email).waitFor({ state: "detached" });
    await button("Ordenar por Correo").click();
    await page.waitForURL(`${web}/users?sort=email%3Aasc&q=eva`);
    await page.reload();
    await cell(EVA.email).waitFor();
    expect(await cell(BOB.email).count()).toBe(0);
  });

  it("editar cambia el dato en la API, y la búsqueda sigue puesta", async () => {
    await edit(EVA.email);
    await page.getByLabel("Apellido", { exact: true }).fill("Editada");
    await button("Guardar").click();
    await page.getByText("Usuario actualizado.").waitFor();
    await cell(`${EVA.name} Editada`).waitFor();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(page.url()).toBe(`${web}/users?sort=email%3Aasc&q=eva`);
  });

  it("el enlace del alta se ve una sola vez, no queda en ningún sitio y sirve una vez", async () => {
    await page.goto(`${web}/users`);
    await button("Nuevo usuario").click();
    await page.getByLabel("Correo electrónico").fill(NEW.email);
    await page.getByLabel("Nombre", { exact: true }).fill("Nadia");
    await page.getByLabel("Apellido", { exact: true }).fill("Prueba");
    await button("Crear").click();
    const field = page.getByLabel("Enlace para elegir la contraseña");
    const link = await field.inputValue();
    const code = new URL(link).searchParams.get("oobCode") ?? "";
    expect(code.length).toBeGreaterThan(10);

    // Con el diálogo abierto: ni en la dirección, ni guardado, ni al recargar, ni con «atrás» y «adelante».
    const nowhere = async () => {
      expect(page.url()).not.toContain(code);
      expect(JSON.stringify(await storedData())).not.toContain(code);
      expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(code);
    };
    await nowhere();
    await page.reload();
    await cell(NEW.email).waitFor();
    expect(await field.count()).toBe(0);
    await page.goto(`${web}/profile`);
    await page.goBack();
    await cell(NEW.email).waitFor();
    expect(await field.count()).toBe(0);
    expect(await page.content()).not.toContain(code);
    await nowhere();

    await Promise.all(reading);
    const carriers = received.filter(({ url, headers, body }) =>
      (url + headers + body).includes(code),
    );
    expect(carriers.map(({ url }) => url)).toEqual([`${web}/api/users`]);
    expect(JSON.parse(carriers[0]?.headers ?? "{}")).toMatchObject({ "cache-control": "no-store" });
    for (const service of [webService, apiService]) {
      expect(service.output().includes(code)).toBe(false);
    }

    const choose = () => fetch(`${link}&newPassword=${encodeURIComponent(NEW.password)}`);
    expect((await choose()).status).toBe(200);
    expect((await choose()).status).not.toBe(200);
  });

  it("un correo repetido se explica en su campo", async () => {
    await button("Nuevo usuario").click();
    await page.getByLabel("Correo electrónico").fill(NEW.email);
    await page.getByLabel("Nombre", { exact: true }).fill("Nadia");
    await page.getByLabel("Apellido", { exact: true }).fill("Prueba");
    await button("Crear").click();
    await page.locator('[aria-invalid="true"]').waitFor();
    expect(await page.getByLabel("Enlace para elegir la contraseña").count()).toBe(0);
    await button("Cancelar").click();
  });

  it("acciones masivas: cambian las cuentas elegidas, y la propia no se puede desactivar", async () => {
    const pick = (email: string) =>
      page.getByRole("row").filter({ hasText: email }).getByRole("checkbox").click();
    await pick(ANA.email);
    expect(await button("Desactivar seleccionados").isDisabled()).toBe(true);
    await pick(ANA.email);
    await pick(EVA.email);
    await pick(NEW.email);
    await button("Desactivar seleccionados").click();
    await page.getByText("2 usuarios actualizados.").waitFor();
    await page.goto(`${web}/users?filter[status]=INACTIVE`);
    for (const { email } of [BOB, EVA, NEW]) await cell(email).waitFor();
    await pick(EVA.email);
    await button("Activar seleccionados").click();
    await cell(EVA.email).waitFor({ state: "detached" });
  });

  it("sin permiso no hay menú ni datos, y llamar a mano a las rutas no cambia nada", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    await tab.goto(`${web}/login`);
    await fill(EVA_NEW, tab);
    await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    expect(await tab.getByRole("link", { name: "Usuarios" }).count()).toBe(0);
    await tab.goto(`${web}/users`);
    await tab.getByText("Acceso denegado").waitFor();
    expect(await tab.content()).not.toContain(ANA.email);

    const id = await idOf("users", NEW.email);
    const cookie = `__session=${(await sessionCookie(theirs))?.value}`;
    for (const [method, path, body] of [
      ["POST", "/api/users", { email: "x@example.com", firstName: "X", lastName: "Y" }],
      ["PATCH", `/api/users/${id}`, { firstName: "Cambiada" }],
      ["PATCH", `/api/users/${id}/status`, { status: "ACTIVE" }],
      ["PUT", `/api/users/${id}/roles`, { roleIds: [] }],
    ] as const) {
      const response = await fetch(web + path, {
        method,
        headers: {
          cookie,
          origin: web,
          "x-csrf-protection": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      expect(response.status, `${method} ${path}`).toBe(403);
    }
    await page.goto(`${web}/users`);
    await cell("Nadia Prueba").waitFor();
    expect(await cell("x@example.com").count()).toBe(0);
    const line = page.getByRole("row").filter({ hasText: NEW.email });
    await line.getByText("Inactivo").waitFor();
    await theirs.close();
  });

  it("si se le quita el permiso con la página abierta, se explica y deja de ver los datos", async () => {
    const superAdmin = page.getByRole("checkbox", { name: "SUPER_ADMIN" });
    const toggle = async () => {
      await edit(EVA.email);
      await superAdmin.click();
      await button("Guardar").click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    };
    await toggle();
    const theirs = await newContext();
    const tab = await theirs.newPage();
    await tab.goto(`${web}/login?from=/users`);
    await fill(EVA_NEW, tab);
    const line = tab.getByRole("row").filter({ hasText: NEW.email });
    await line.waitFor();
    await toggle();

    await line.getByRole("button").last().click();
    await tab.getByRole("menuitem", { name: "Activar" }).click();
    await tab.getByText("Acceso denegado").waitFor();
    // Quedan solo los datos con los que se cargó esta página, cuando aún tenía permiso; al recargar, ni eso.
    const shown = () =>
      tab.evaluate(() => {
        const copy = document.documentElement.cloneNode(true) as HTMLElement;
        for (const script of copy.querySelectorAll("script")) script.remove();
        return copy.outerHTML;
      });
    expect(await shown()).not.toContain(NEW.email);
    await tab.reload();
    await tab.getByText("Acceso denegado").waitFor();
    expect(await tab.content()).not.toContain(NEW.email);
    await theirs.close();
  });

  it("roles: se crea uno con permisos del catálogo, y los de sistema no se tocan", async () => {
    await page.goto(web);
    await page.getByRole("link", { name: "Roles" }).click();
    await actions("SUPER_ADMIN");
    for (const name of [/Editar/, /Eliminar/]) {
      const item = page.getByRole("menuitem", { name });
      expect(await item.getAttribute("aria-disabled")).toBe("true");
    }
    await page.keyboard.press("Escape");

    await button("Nuevo rol").click();
    await page.getByLabel("Nombre", { exact: true }).fill("Consulta");
    await page.getByRole("checkbox", { name: /users:read/ }).click();
    await button("Crear").click();
    await page.getByText("Rol creado.").waitFor();
    await cell("Consulta").waitFor();

    // El mismo nombre otra vez.
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await button("Nuevo rol").click();
    await page.getByLabel("Nombre", { exact: true }).fill("Consulta");
    await button("Crear").click();
    await page.locator('[aria-invalid="true"]').waitFor();
    await button("Cancelar").click();
  });

  it("quien tiene ese rol ve solo lo suyo; al cambiarlo y al borrarlo, lo nota enseguida", async () => {
    await page.goto(`${web}/users`);
    await edit(EVA.email);
    await page.getByRole("checkbox", { name: "Consulta" }).click();
    await button("Guardar").click();
    await page.getByText("Usuario actualizado.").waitFor();

    const theirs = await newContext();
    const tab = await theirs.newPage();
    await tab.goto(`${web}/login?from=/users`);
    await fill(EVA_NEW, tab);
    await tab.getByRole("cell", { name: ANA.email, exact: true }).waitFor();
    expect(await tab.getByRole("link", { name: "Roles" }).count()).toBe(0);
    expect(await tab.getByRole("button", { name: "Nuevo usuario" }).count()).toBe(0);
    await tab.goto(`${web}/roles`);
    await tab.getByText("Acceso denegado").waitFor();

    // A mano, con su sesión: la API lo rechaza y no cambia nada.
    const id = await idOf("roles", "Consulta");
    const cookie = `__session=${(await sessionCookie(theirs))?.value}`;
    for (const [method, path, body] of [
      ["POST", "/api/roles", { name: "Colada" }],
      ["PATCH", `/api/roles/${id}`, { permissions: ["roles:manage"] }],
      ["DELETE", `/api/roles/${id}`, undefined],
    ] as const) {
      const response = await fetch(web + path, {
        method,
        headers: {
          cookie,
          origin: web,
          "x-csrf-protection": "1",
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      expect(response.status, `${method} ${path}`).toBe(403);
    }

    await page.goto(`${web}/roles`);
    await cell("Consulta").waitFor();
    expect(await cell("Colada").count()).toBe(0);
    await actions("Consulta");
    await page.getByRole("menuitem", { name: "Editar" }).click();
    await page.getByRole("checkbox", { name: /roles:read/ }).click();
    await button("Guardar").click();
    await page.getByText("Rol actualizado.").waitFor();
    await tab.reload();
    await tab.getByRole("cell", { name: "Consulta", exact: true }).waitFor();
    expect(await tab.getByRole("button", { name: "Nuevo rol" }).count()).toBe(0);

    await page.getByRole("dialog").waitFor({ state: "detached" });
    await actions("Consulta");
    await page.getByRole("menuitem", { name: "Eliminar" }).click();
    await page.getByText("1 usuario perderá este rol.").waitFor();
    await button("Eliminar").click();
    await page.getByText("Rol eliminado.").waitFor();
    await cell("Consulta").waitFor({ state: "detached" });
    await tab.reload();
    await tab.getByText("Acceso denegado").waitFor();
    await theirs.close();
  });

  it("ajustes: cerrar y abrir el registro se nota en la entrada, y restablecer lo deja como estaba", async () => {
    const guest = await newContext();
    const door = await guest.newPage();
    const offered = async () => {
      await door.goto(`${web}/login`);
      await button("Entrar", door).waitFor();
      return door.getByRole("link", { name: "Crea una" }).count();
    };
    expect(await offered()).toBe(1);

    await page.goto(web);
    await page.getByRole("link", { name: "Ajustes" }).click();
    const toggle = page.getByRole("switch").first();
    // Los diálogos se cierran con una animación: hasta que acaba, siguen en la página.
    const closed = () => page.getByRole("alertdialog").waitFor({ state: "detached" });
    await toggle.click();
    await page.getByRole("switch", { checked: false }).first().waitFor();
    await page.getByText(`por ${ANA.email}`).waitFor();
    expect(await offered()).toBe(0);

    await toggle.click();
    await button("Abrir registro").click();
    await closed();
    await page.getByRole("switch", { checked: true }).first().waitFor();
    expect(await offered()).toBe(1);

    await button("Restablecer").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Restablecer" }).click();
    await closed();
    await button("Restablecer").waitFor({ state: "detached" });
    expect(await offered()).toBe(1);
    await guest.close();
  });

  it("sin permiso no hay ajustes, y llamar a mano a las rutas no cambia nada", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    await tab.goto(`${web}/login?from=/settings`);
    await fill(EVA_NEW, tab);
    await tab.getByText("Acceso denegado").waitFor();
    expect(await tab.getByRole("link", { name: "Ajustes" }).count()).toBe(0);
    const cookie = `__session=${(await sessionCookie(theirs))?.value}`;
    for (const method of ["PATCH", "DELETE"]) {
      const response = await fetch(`${web}/api/settings/public_registration`, {
        method,
        headers: {
          cookie,
          origin: web,
          "x-csrf-protection": "1",
          "content-type": "application/json",
        },
        ...(method === "PATCH" ? { body: '{"value":false}' } : {}),
      });
      expect(response.status, method).toBe(403);
    }
    await page.reload();
    await page.getByRole("switch", { checked: true }).first().waitFor();
    await theirs.close();
  });

  it("editar el perfil: la cookie de idioma, la API y la página quedan de acuerdo, y el menú dice el nombre nuevo", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    await tab.goto(`${web}/login?from=/profile`);
    await fill(EVA_NEW, tab);
    await button("Guardar cambios", tab).waitFor();
    await page.goto(`${web}/profile`);
    /** El idioma según la cookie, según la API y según la página. */
    const languages = async (on: BrowserContext, shown: Page) => {
      const me = await fetch(`${api}/auth/me`, {
        headers: { cookie: `__session=${(await sessionCookie(on))?.value}` },
      });
      const { user } = (await me.json()) as { user: { locale: string } };
      const cookie = (await on.cookies()).find(({ name }) => name === "language")?.value;
      return [cookie, user.locale, await shown.locator("html").getAttribute("lang")];
    };
    // Si se recargara, la marca se perdería: todo cambia sin recargar.
    for (const on of [page, tab]) {
      await on.evaluate(() => Object.assign(window, { sameDocument: true }));
    }

    // Las dos personas guardan a la vez.
    await tab.getByLabel("Nombre", { exact: true }).fill("Genoveva");
    await tab.getByRole("combobox").click();
    await tab.getByRole("option", { name: "English" }).click();
    await page.getByLabel("Nombre", { exact: true }).fill("Anabel");
    await Promise.all([
      button("Guardar cambios", tab).click(),
      button("Guardar cambios", page).click(),
    ]);
    await tab.getByText("Profile updated.").waitFor();
    await page.getByText("Perfil actualizado.").waitFor();

    const englishMenu = tab.getByRole("button", { name: "User menu" });
    for (const reload of [false, true]) {
      if (reload) await Promise.all([tab.reload(), page.reload()]);
      // El título y «Member since» los pinta el servidor.
      await tab.getByRole("heading", { name: "Profile", exact: true }).waitFor();
      await tab.getByText("Member since").waitFor();
      await englishMenu.getByText("Genoveva").waitFor();
      expect(await languages(theirs, tab)).toEqual(["en", "en", "en"]);
      await page.getByRole("heading", { name: "Perfil", exact: true }).waitFor();
      await menu().getByText("Anabel").waitFor();
      expect(await languages(context, page)).toEqual(["es", "es", "es"]);
      expect(await tab.content()).not.toMatch(/Anabel|ana@example/);
      expect(await page.content()).not.toMatch(/Genoveva|eva@example/);
      for (const on of [page, tab]) {
        expect(await on.evaluate(() => "sameDocument" in window)).toBe(!reload);
      }
    }

    // Sin la cabecera contra CSRF, o desde otro sitio, no cambia nada. Con ellas, tampoco lo que no es suyo.
    const cookie = `__session=${(await sessionCookie(theirs))?.value}`;
    const change = (url: string, body: object, headers: Record<string, string>) =>
      fetch(`${url}/auth/me`, {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
    const good = { origin: web, "x-csrf-protection": "1" };
    const attempts: [string, object, Record<string, string>, number][] = [
      [`${web}/api`, { firstName: "Intrusa" }, { origin: web }, 403],
      [`${web}/api`, { firstName: "Intrusa" }, { ...good, origin: "https://evil.com" }, 403],
    ];
    for (const extra of [
      { email: "otra@example.com" },
      { status: "INACTIVE" },
      { roleIds: [] },
      { roles: ["super-admin"] },
    ]) {
      for (const url of [`${web}/api`, api]) {
        attempts.push([url, { firstName: "Intrusa", ...extra }, good, 400]);
      }
    }
    for (const [url, body, headers, status] of attempts) {
      const response = await change(url, body, headers);
      expect(response.status, `${url} ${JSON.stringify(body)}`).toBe(status);
    }
    await tab.reload();
    await englishMenu.getByText("Genoveva").waitFor();
    await theirs.close();
  });

  it("al entrar desde otro navegador se aplica el idioma del perfil, y no el del navegador", async () => {
    // Eva guardó «English» en la prueba anterior. Este navegador es nuevo y está en español.
    const other = await newContext();
    const tab = await other.newPage();
    const lang = () => tab.locator("html").getAttribute("lang");
    const cookie = async () =>
      (await other.cookies()).find(({ name }) => name === "language")?.value;
    await tab.goto(`${web}/login`);
    await button("Entrar", tab).waitFor();
    expect([await lang(), await cookie()]).toEqual(["es", undefined]);

    const first = tab.waitForResponse(
      (response) => response.url() === `${web}/` && response.request().isNavigationRequest(),
    );
    await fill(EVA_NEW, tab);
    // Ya desde el primer HTML: no se ve antes en español.
    expect(await (await first).text()).toContain('<html lang="en"');
    await tab.getByText("Your account has no permissions yet").waitFor();
    expect([await lang(), await cookie()]).toEqual(["en", "en"]);

    // Con la sesión abierta manda el selector, también al recargar.
    await button("Language", tab).click();
    await tab.getByRole("menuitemradio", { name: "Español" }).click();
    await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    await tab.reload();
    await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    expect([await lang(), await cookie()]).toEqual(["es", "es"]);

    // Al volver a entrar, otra vez el del perfil, aunque este navegador recuerde el español.
    await menu(tab).click();
    await tab.getByRole("menuitem", { name: "Cerrar sesión", exact: true }).click();
    await button("Entrar", tab).waitFor();
    // Otra carga completa: rellenar antes de que arranque la página perdería lo escrito.
    await tab.goto(`${web}/login`);
    await fill(EVA_NEW, tab);
    await tab.getByText("Your account has no permissions yet").waitFor();
    expect([await lang(), await cookie()]).toEqual(["en", "en"]);

    // Las pruebas siguientes la esperan en español.
    await tab.goto(`${web}/profile`);
    await tab.getByRole("combobox").click();
    await tab.getByRole("option", { name: "Español" }).click();
    await button("Save changes", tab).click();
    await tab.getByText("Perfil actualizado.").waitFor();
    await other.close();
  });

  it("cerrar sesión en todos los dispositivos cierra también los otros navegadores", async () => {
    const [one, two] = [await newContext(), await newContext()];
    const [here, there] = [await one.newPage(), await two.newPage()];
    for (const tab of [here, there]) {
      await tab.goto(`${web}/login`);
      await fill(EVA_NEW, tab);
      await tab.getByText("Tu cuenta aún no tiene permisos").waitFor();
    }
    // Firebase anota la revocación en segundos: una sesión abierta en el mismo segundo seguiría valiendo.
    await here.waitForTimeout(1100);
    await menu(here).click();
    await here.getByRole("menuitem", { name: "Cerrar sesión en todos los dispositivos" }).click();
    await button("Entrar", here).waitFor();
    expect(await sessionCookie(one)).toBeUndefined();

    expect(await sessionCookie(two)).toBeDefined();
    await there.goto(`${web}/profile`);
    await there.getByText("Tu sesión ha terminado").waitFor();
    await one.close();
    await two.close();
    await page.reload();
    await menu().getByText(ANA.email).waitFor();
  });

  it("ninguna pantalla infringe la CSP, con sus paneles, listas y avisos abiertos", async () => {
    const theirs = await newContext();
    const tab = await theirs.newPage();
    const blocked: string[] = [];
    tab.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) blocked.push(message.text());
    });
    for (const path of ["/login", "/register", "/forgot-password"]) {
      const response = await tab.goto(`${web}${path}`);
      expect(await response?.headerValue("content-security-policy")).toContain("'strict-dynamic'");
      // Un envío vacío: los mensajes de validación pasan por zod.
      await tab.locator("form button[type=submit]").click();
      await tab.locator('[data-slot="form-message"]').first().waitFor();
    }
    await tab.goto(`${web}/login`);
    await fill(ANA, tab);
    await menu(tab).waitFor();

    const open = async (path: string) => {
      await tab.goto(`${web}${path}`);
      await tab.locator("main, [data-slot=sidebar-inset]").first().waitFor();
    };
    for (const width of [1280, 390]) {
      await tab.setViewportSize({ width, height: 800 });
      for (const path of ["/", "/profile", "/users", "/roles", "/settings", "/no-existe"]) {
        await open(path);
        // Lo que pinta el servidor conserva sus estilos: el control nativo de una lista no se ve.
        // De una vez: Radix quita algunos al arrancar la página.
        const widths = await tab
          .locator("select[aria-hidden=true]")
          .evaluateAll((natives) => natives.map((native) => native.getBoundingClientRect().width));
        expect(Math.max(0, ...widths), path).toBeLessThanOrEqual(1);
      }
    }
    // El menú del móvil es un panel aparte.
    await open("/");
    await tab.locator("[data-sidebar=trigger]").click();
    await tab.getByRole("dialog").waitFor();
    await tab.setViewportSize({ width: 1280, height: 800 });

    await open("/profile");
    await tab.getByRole("combobox").click();
    await tab.getByRole("option").first().waitFor();
    await tab.keyboard.press("Escape");
    for (const path of ["/users", "/roles"]) {
      await open(path);
      await button(path === "/users" ? "Nuevo usuario" : "Nuevo rol", tab).click();
      await tab.getByRole("dialog").waitFor();
      await tab.keyboard.press("Escape");
      await tab.getByRole("dialog").waitFor({ state: "detached" });
    }
    await open("/settings");
    await tab.getByRole("switch").first().click();
    await tab.getByRole("switch", { checked: false }).first().waitFor();
    await tab.getByRole("switch").first().click();
    await button("Abrir registro", tab).click();
    await tab.getByRole("alertdialog").waitFor({ state: "detached" });
    await tab.getByRole("switch", { checked: true }).first().waitFor();

    // El aviso se ve en su sitio: los estilos de sonner se aplicaron.
    await open("/roles");
    await button("Nuevo rol", tab).click();
    await tab.getByLabel("Nombre", { exact: true }).fill("Avisos");
    await tab.getByRole("checkbox", { name: /users:read/ }).click();
    await button("Crear", tab).click();
    await tab.getByText("Rol creado.").waitFor();
    const toaster = tab.locator("[data-sonner-toaster]");
    expect(await toaster.evaluate((element) => getComputedStyle(element).position)).toBe("fixed");

    // Ni aquí ni en ninguna de las pruebas anteriores, que usan todas las pantallas.
    expect(blocked).toEqual([]);
    expect(violations).toEqual([]);

    // Testigo: lo que intentaría un atacante sí se bloquea, y se nota.
    await tab.evaluate(async () => {
      const add = (html: string) => {
        const box = document.createElement("div");
        box.innerHTML = html;
        document.body.append(box);
      };
      add('<img src="data:," onerror="window.hacked = 1">');
      add('<p style="color: red">x</p><style>p { color: red }</style>');
      const base = document.createElement("base");
      base.href = "https://evil.example/";
      document.head.append(base);
      const form = document.createElement("form");
      form.action = "https://evil.example/";
      document.body.append(form);
      form.submit();
      await fetch("https://evil.example/").catch(() => undefined);
    });
    expect(await tab.evaluate(() => "hacked" in window)).toBe(false);
    // Y un script colado en el HTML, sin el nonce.
    await tab.route(`${web}/profile`, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        "</body>",
        "<script>window.hacked = 2</script></body>",
      );
      expect(body).toContain("window.hacked");
      await route.fulfill({ response, body });
    });
    await open("/profile");
    const seen = () => new Set(violations.map((text) => text.split(" ")[1]));
    await expect
      .poll(() => [...seen()].sort())
      .toEqual(
        expect.arrayContaining([
          "base-uri",
          "connect-src",
          "form-action",
          "script-src-attr",
          "script-src-elem",
          "style-src-attr",
          "style-src-elem",
        ]),
      );
    expect(await tab.evaluate(() => "hacked" in window)).toBe(false);
    violations.length = 0;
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
      for (const secret of [PROXY_SECRET, EVA.name, "Genoveva", ...passwords, ...credentials]) {
        expect(service.output().includes(secret)).toBe(false);
      }
    }
    // Lo que se buscó tampoco.
    expect(webService.output()).not.toMatch(/q=eva|@example\.com/);
  });

  it("el navegador solo llamó a esta máquina y a la dirección de Firebase que admite la CSP", () => {
    // La de Firebase la atiende el emulador: `routeGoogle` la desvía. La otra es el testigo de la CSP, que no llegó a salir.
    expect([...hosts].filter((host) => host !== HOST && host !== "evil.example")).toEqual([
      "identitytoolkit.googleapis.com",
    ]);
  });
});
