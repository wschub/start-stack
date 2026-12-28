import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

/**
 * Un puerto que asigna el sistema, libre en IPv4 y en IPv6. Nunca uno fijo: en 3000 o 5173 puede haber un
 * proyecto de quien ejecuta las pruebas, y el navegador acabaría iniciando sesión en él.
 */
export function ownPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "::", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export interface Service {
  output: () => string;
  stop: () => Promise<void>;
}

/** Arranca un proceso propio y espera a que `ready` lo dé por bueno. Si muere antes, falla con su salida. */
export async function startService(
  [command, ...args]: [string, ...string[]],
  options: { cwd: string; env?: Record<string, string>; ready: () => Promise<boolean> },
): Promise<Service> {
  let output = "";
  // En su propio grupo: al parar se cierran también los procesos hijos, y solo esos.
  const child: ChildProcess = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  let ended = false;
  const closed = new Promise<void>((resolve) => {
    const end = () => {
      ended = true;
      resolve();
    };
    child.once("close", end);
    child.once("error", (error) => {
      output += error.message;
      end();
    });
  });
  const stop = async () => {
    if (!ended && child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
    await closed;
  };

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const ready = await options.ready().catch(() => false);
    // Ya terminado: si algo responde en ese puerto, no es este proceso.
    if (ended) break;
    if (ready) return { output: () => output, stop };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await stop();
  throw new Error(`${command} ${args.join(" ")} did not start:\n${output.slice(-3000)}`);
}
