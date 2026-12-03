import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export interface ApiProcess {
  port: number;
  /** Todo lo escrito hasta ahora en stdout y stderr. */
  output(): string;
  /** Código de salida, cuando el proceso termina solo. */
  exited: Promise<number | null>;
  /** Espera a que la salida cumpla el patrón; falla si el proceso termina antes o se agota el tiempo. */
  waitFor(pattern: RegExp, timeoutMs?: number): Promise<string>;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => {
        if (typeof address === "object" && address) resolve(address.port);
        else reject(new Error("no se pudo reservar un puerto"));
      });
    });
  });
}

/** Arranca la API de verdad (src/main.ts) en otro proceso, solo con las variables que se le pasan. */
export async function startApi(variables: Record<string, string>): Promise<ApiProcess> {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
    cwd: ROOT,
    env: { PATH: process.env["PATH"], ...variables, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  let finished = false;
  const collect = (chunk: Buffer) => (text += chunk.toString("utf8"));
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const exited = new Promise<number | null>((resolve) =>
    child.once("close", (code) => {
      finished = true;
      resolve(code);
    }),
  );

  return {
    port,
    output: () => text,
    exited,
    async waitFor(pattern, timeoutMs = 20_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const match = pattern.exec(text);
        if (match) return match[0];
        if (finished || Date.now() > deadline) {
          throw new Error(`La salida de la API no cumple ${String(pattern)}:\n${text}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
    async stop() {
      child.kill("SIGKILL");
      await exited;
    },
  };
}
