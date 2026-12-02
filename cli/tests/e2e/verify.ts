import { processRunner, type RunResult } from "../../src/runner.ts";
import { PLAIN_OUTPUT_ENV, stripAnsi } from "./ansi.ts";

/**
 * Los contenedores de las pruebas de integración (Testcontainers) a veces no llegan a publicar sus puertos en
 * 30 s cuando Docker va cargado: es un fallo de la máquina, no del proyecto. Solo ese fallo se reintenta, una vez.
 */
const DOCKER_FLAKE = /Timed out after \d+ms while waiting for container ports to be bound/;

/**
 * Ejecuta `npm run verify` sin color y devuelve la salida ya limpia de secuencias ANSI: las aserciones de texto
 * (p. ej. "Tests  N passed") no pueden depender de si vitest decidió pintar la salida (FORCE_COLOR en CI).
 */
async function verifyOnce(cwd: string): Promise<RunResult> {
  const result = await processRunner.run("npm", ["run", "verify"], {
    cwd,
    env: { ...PLAIN_OUTPUT_ENV },
  });
  return { ...result, output: stripAnsi(result.output) };
}

export async function runVerify(cwd: string): Promise<RunResult> {
  const first = await verifyOnce(cwd);
  if (first.code === 0 || !DOCKER_FLAKE.test(first.output)) return first;
  return verifyOnce(cwd);
}
