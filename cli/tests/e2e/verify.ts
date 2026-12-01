import { processRunner } from "../../src/runner.ts";

/**
 * Los contenedores de las pruebas de integración (Testcontainers) a veces no llegan a publicar sus puertos en
 * 30 s cuando Docker va cargado: es un fallo de la máquina, no del proyecto. Solo ese fallo se reintenta, una vez.
 */
const DOCKER_FLAKE = /Timed out after \d+ms while waiting for container ports to be bound/;

export async function runVerify(cwd: string) {
  const first = await processRunner.run("npm", ["run", "verify"], { cwd });
  if (first.code === 0 || !DOCKER_FLAKE.test(first.output)) return first;
  return processRunner.run("npm", ["run", "verify"], { cwd });
}
