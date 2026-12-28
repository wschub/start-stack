import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export interface ApiProcess {
  /**
   * Espera a que la API escuche y devuelve su dirección, que solo puede ser suya (ver `own-address.ts`). Usa siempre
   * esta: con `localhost` o con otro puerto podría responder otro programa.
   */
  url(): Promise<string>;
  /** Todo lo escrito hasta ahora en stdout y stderr. */
  output(): string;
  /** Código de salida, cuando el proceso termina solo. */
  exited: Promise<number | null>;
  /** Espera a que la salida cumpla el patrón; falla si el proceso termina antes o se agota el tiempo. */
  waitFor(pattern: RegExp, timeoutMs?: number): Promise<string>;
  stop(): Promise<void>;
}

/** Arranca la API de verdad (src/main.ts) en otro proceso, solo con las variables que se le pasan. */
export async function startApi(
  variables: Record<string, string>,
  entry = "src/main.ts",
): Promise<ApiProcess> {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "--import", "./tests/helpers/own-address.ts", entry],
    {
      cwd: ROOT,
      env: { PATH: process.env["PATH"], ...variables },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  let text = "";
  let finished = false;
  let address: string | undefined;
  const collect = (chunk: Buffer) => (text += chunk.toString("utf8"));
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  // tsx también puede mandar mensajes: solo interesa el de `own-address.ts`.
  child.on("message", (message: { url?: string }) => (address ??= message.url));
  const exited = new Promise<number | null>((resolve) =>
    child.once("close", (code) => {
      finished = true;
      resolve(code);
    }),
  );

  /** Repite `check` hasta que devuelva algo; falla si el proceso termina antes o se agota el tiempo. */
  async function until<T>(check: () => T | undefined, what: string, timeoutMs: number): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = check();
      if (value !== undefined) return value;
      if (finished || Date.now() > deadline) throw new Error(`${what}:\n${text}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  return {
    url: () => until(() => address, "La API no llegó a escuchar", 20_000),
    output: () => text,
    exited,
    waitFor: (pattern, timeoutMs = 20_000) =>
      until(
        () => pattern.exec(text)?.[0],
        `La salida de la API no cumple ${String(pattern)}`,
        timeoutMs,
      ),
    async stop() {
      child.kill("SIGKILL");
      await exited;
    },
  };
}
