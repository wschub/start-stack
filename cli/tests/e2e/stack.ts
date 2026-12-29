import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

/**
 * La única dirección de las pruebas. Escuchando justo en ella, el puerto es exclusivo: si ya es de otro programa,
 * arrancar falla. En todas las interfaces, macOS deja convivir a los dos y las peticiones le llegarían a él.
 */
export const HOST = "127.0.0.1";

/** Si nadie escucha en ese puerto, ni en HOST ni en todas las interfaces. Una dirección que no existe aquí no cuenta. */
async function isFree(port: number): Promise<boolean> {
  for (const host of [HOST, "0.0.0.0", "::"]) {
    const taken = await new Promise<boolean>((resolve) => {
      const server = createServer();
      server.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRINUSE"));
      server.listen(port, host, () => server.close(() => resolve(false)));
    });
    if (taken) return false;
  }
  return true;
}

// Cada proceso empieza en un sitio al azar, para no coincidir con otra ejecución.
let nextPort = 20_000 + Math.floor(Math.random() * 10_000);

/**
 * Un puerto libre, distinto cada vez. Está por debajo de los que el sistema reparte a las conexiones salientes (desde 32768
 * en Linux y 49152 en macOS): de esos, `npm install` podría quedarse con él antes de que se use. Nunca es uno fijo: en 3000
 * o 5173 puede haber un proyecto de quien ejecuta las pruebas. Si aun así otro programa lo toma, `startService` lo detecta
 * sin hablar con él.
 */
export async function ownPort(): Promise<number> {
  for (;;) {
    const port = nextPort++;
    if (port >= 32_768) throw new Error("No free port below 32768");
    if (await isFree(port)) return port;
  }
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
