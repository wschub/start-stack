import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

/**
 * La única dirección de las pruebas. Escuchando justo en ella, el puerto es exclusivo: si ya es de otro programa,
 * arrancar falla. En todas las interfaces, macOS deja convivir a los dos y las peticiones le llegarían a él.
 */
export const HOST = "127.0.0.1";

/**
 * Un puerto libre en HOST, que asigna el sistema. Nunca uno fijo: en 3000 o 5173 puede haber un proyecto de quien
 * ejecuta las pruebas. Otro programa puede tomarlo antes de usarlo: `startService` lo detecta sin hablar con él.
 */
export function ownPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, HOST, () => {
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

/**
 * Arranca un proceso propio, que debe escuchar en HOST. No se le hace ninguna petición (`ready`) hasta que él mismo
 * dice que ya escucha (`listening`): antes, en ese puerto podría responder otro. Si muere, falla con su salida.
 */
export async function startService(
  [command, ...args]: [string, ...string[]],
  options: {
    cwd: string;
    env?: Record<string, string>;
    listening: string;
    ready: () => Promise<boolean>;
  },
): Promise<Service> {
  let output = "";
  // En su propio grupo: al parar se cierran también los procesos hijos, y solo esos.
  const child: ChildProcess = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...options.env },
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
    if (ended) break;
    const ready = output.includes(options.listening) && (await options.ready().catch(() => false));
    if (ready) return { output: () => output, stop };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await stop();
  throw new Error(`${command} ${args.join(" ")} did not start:\n${output.slice(-3000)}`);
}
