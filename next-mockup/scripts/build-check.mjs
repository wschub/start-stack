// Compila la web con valores reconocibles en las variables del servidor y comprueba que ninguno, ni el código que los usa,
// acaba en el JavaScript que descarga el navegador (.next/static).
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const secrets = {
  PROXY_SECRET: "canary-proxy-secret-0123456789-abcdefghijklmnopqrstuvwxyz",
  API_URL: "http://canary-api.invalid:3000",
  APP_ORIGIN: "http://canary-web.invalid",
};
const build = spawnSync("npx", ["next", "build"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, ...secrets, CLIENT_IP_HOPS: "1", NEXT_TELEMETRY_DISABLED: "1" },
});
if (build.status !== 0) process.exit(1);

const folder = join(root, ".next/static");
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const text = files.map((file) => readFileSync(file, "latin1")).join("\n");

const forbidden = [...Object.values(secrets), "PROXY_SECRET", "x-proxy-secret", "api_failure"];
const found = forbidden.filter((value) => text.toLowerCase().includes(value.toLowerCase()));
// Testigo: si esto no aparece, no se está mirando el JavaScript de la web y «no encontrado» no diría nada.
const control = "/api/auth/session";
if (!text.includes(control)) {
  console.error(
    `No se encontró "${control}" en ${files.length} archivos: la comprobación no vale.`,
  );
  process.exit(1);
}
if (found.length > 0) {
  console.error(`En el JavaScript del navegador aparece: ${found.join(", ")}`);
  process.exit(1);
}
console.log(`${files.length} archivos públicos revisados: ningún dato del servidor.`);
