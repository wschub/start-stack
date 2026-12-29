import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext } from "playwright-core";
import { expect } from "vitest";
import { processRunner } from "../../src/runner.ts";
import { HOST, ownPort, type Service, startService } from "./stack.ts";

/** Lo que comparten las pruebas con navegador: el emulador de Firebase y los `.env`. */
export const FIREBASE_PROJECT = "demo-e2e";
// Fija: es una herramienta de la prueba, que no llega a ningún proyecto generado.
const FIREBASE_TOOLS = "firebase-tools@16.0.1";

/** Hace que la API, que escucha en todas las interfaces, lo haga solo en HOST. */
export const LOOPBACK = new URL("./loopback.ts", import.meta.url).href;

export async function run(
  command: string,
  args: string[],
  cwd: string,
  env?: Record<string, string>,
) {
  const result = await processRunner.run(command, args, { cwd, ...(env ? { env } : {}) });
  expect(result.code, `${command} ${args.join(" ")}\n${result.output.slice(-3000)}`).toBe(0);
}

export function setEnv(path: string, values: Record<string, string>): void {
  let text = readFileSync(path, "utf8");
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`^${name}=.*$`, "m");
    text = line.test(text)
      ? text.replace(line, () => `${name}=${value}`)
      : `${text}\n${name}=${value}\n`;
  }
  writeFileSync(path, text);
}

export const responds = (url: string, text: string) => async () =>
  (await (await fetch(url)).text()).includes(text);

export async function startEmulator(workspace: string): Promise<Service & { url: string }> {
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

/** El SDK llama a Google con `fetch`; con este script, al emulador. Lo que va a nuestros servidores no se toca. */
export const redirectGoogle = (emulator: string): string => `{
  const original = window.fetch;
  const google = /^https:\\/\\/(identitytoolkit|securetoken)\\.googleapis\\.com/;
  window.fetch = (input, init) =>
    original(typeof input === "string" ? input.replace(google, ${JSON.stringify(emulator)} + "/$1.googleapis.com") : input, init);
}`;

/**
 * Lo mismo, pero en la red y no dentro de la página: el navegador pide la dirección de Google, así que aplica la CSP de
 * producción tal cual. La respuesta la da el emulador, y nada sale de esta máquina.
 */
export const routeGoogle = (context: BrowserContext, emulator: string): Promise<unknown> =>
  context.route(/^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `${emulator}/${url.host}${url.pathname}${url.search}`,
    });
    await route.fulfill({ response });
  });

/** Lo que la API necesita para hablar con el emulador. La clave es desechable: contra él no abre nada. */
export function firebaseApiEnv(emulator: string): Record<string, string> {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    FIREBASE_PROJECT_ID: FIREBASE_PROJECT,
    FIREBASE_CLIENT_EMAIL: `e2e@${FIREBASE_PROJECT}.iam.gserviceaccount.com`,
    FIREBASE_PRIVATE_KEY: JSON.stringify(privateKey.export({ type: "pkcs8", format: "pem" })),
    FIREBASE_AUTH_EMULATOR_HOST: new URL(emulator).host,
  };
}
