import { type ChildProcess, spawn } from "node:child_process";
import {
  createServer,
  type IncomingHttpHeaders,
  request as httpRequest,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

export const HOST = "127.0.0.1";
const ROOT = join(import.meta.dirname, "../..");

const listen = (server: Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, HOST, () => resolve((server.address() as AddressInfo).port)),
  );

/** Un puerto libre que asigna el sistema: nunca uno fijo, que puede ser de otro programa. */
export async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export interface Received {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
  /** Cuándo llegó, en milisegundos. */
  at: number;
}

export interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string | string[]>;
  delay?: number;
}

/** Una API simulada que apunta todo lo que recibe. */
export async function fakeApi(answer: (request: Received) => Reply) {
  const received: Received[] = [];
  const server = createServer((req, res) => {
    let sent = "";
    req.on("data", (chunk: Buffer) => (sent += chunk.toString()));
    req.on("end", () => {
      const { method = "", url = "", headers: incoming } = req;
      const request = { method, url, headers: incoming, body: sent, at: performance.now() };
      received.push(request);
      const { status, body, headers = {}, delay = 0 } = answer(request);
      setTimeout(() => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      }, delay);
    });
  });
  const port = await listen(server);
  return {
    url: `http://${HOST}:${port}`,
    received,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

export interface Web {
  url: string;
  output: () => string;
  stop: () => Promise<void>;
}

/** Arranca `next start` (o `next dev`) en un puerto propio y espera a que diga que escucha. */
export async function startWeb(
  env: Record<string, string>,
  command: "start" | "dev" = "start",
): Promise<Web> {
  const port = await freePort();
  const url = `http://${HOST}:${port}`;
  let output = "";
  const child: ChildProcess = spawn(
    process.execPath,
    [join(ROOT, "node_modules/next/dist/bin/next"), command, "-H", HOST, "-p", String(port)],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: undefined,
        NEXT_TELEMETRY_DISABLED: "1",
        APP_ORIGIN: url,
        ...env,
      } as unknown as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  let ended = false;
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => {
      ended = true;
      resolve();
    }),
  );
  const stop = async () => {
    // Su propio grupo de procesos, y solo ese.
    if (!ended && child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
    await closed;
  };
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !ended) {
    if (output.includes("Ready in")) {
      const up = await send(url, "/login").catch(() => undefined);
      if (up) return { url, output: () => output, stop };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await stop();
  throw new Error(output);
}

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

/** Con `http` y no `fetch`: aquí hace falta poder falsificar `Host`, y ver las redirecciones sin seguirlas. */
export function send(
  base: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      `${base}${path}`,
      { method: options.method ?? "GET", headers: options.headers },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => (body += chunk.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

/** Lo que pide el router al navegar: los datos de la página, no su HTML. Next.js exige primero la huella en `_rsc`. */
export async function navigate(
  base: string,
  path: string,
  { headers }: { headers: Record<string, string> },
): Promise<Answer> {
  const options = { headers: { ...headers, rsc: "1" } };
  const first = await send(base, path, options);
  const location = first.headers.location;
  return first.status === 307 && location?.includes("_rsc") ? send(base, location, options) : first;
}
