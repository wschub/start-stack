// Espera a que npm devuelva una versión recién publicada. Hace falta entre los dos paquetes: create-start-stack
// exige start-stack ^X.Y.Z y, hasta que el registro lo sirve, `npm create start-stack` falla al resolverlo.
//
//   node tools/wait-for-npm.mjs <paquete> <versión>
//
// WAIT_ATTEMPTS (30) intentos separados por WAIT_INTERVAL_SECONDS (10): cinco minutos como máximo. Si se agota,
// falla y el workflow no publica el siguiente paquete.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const [name, version] = process.argv.slice(2);
if (!name || !version) {
  console.error("Uso: node tools/wait-for-npm.mjs <paquete> <versión>");
  process.exit(2);
}
const attempts = Number(process.env.WAIT_ATTEMPTS ?? 30);
const interval = Number(process.env.WAIT_INTERVAL_SECONDS ?? 10);

for (let attempt = 1; attempt <= attempts; attempt++) {
  const result = spawnSync("npm", ["view", `${name}@${version}`, "version", "--prefer-online"], {
    encoding: "utf8",
  });
  if (result.status === 0 && result.stdout.trim() === version) {
    console.log(`${name}@${version} ya está en el registro (intento ${attempt}).`);
    process.exit(0);
  }
  console.log(`${name}@${version} aún no se ve (intento ${attempt} de ${attempts}).`);
  if (attempt < attempts) await sleep(interval * 1000);
}
console.error(`${name}@${version} no apareció en el registro tras ${attempts} intentos.`);
process.exit(1);
