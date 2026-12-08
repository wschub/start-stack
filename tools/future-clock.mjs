// Guarda contra pruebas con caducidad: corre las pruebas rápidas de una carpeta con el reloj adelantado.
//
//   node tools/future-clock.mjs hex-mockup            +1 año y +3 años
//   node tools/future-clock.mjs front-mockup 30       los días que se indiquen
//
// Si algo falla solo aquí, una prueba depende de la fecha en que se ejecuta: normalmente un reloj fijo que no
// llega a todas las piezas (falta pasar `now`). La integración queda fuera: Postgres sigue en la hora real.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [folder = ".", ...requested] = process.argv.slice(2);
const root = resolve(folder);
const shifts = requested.length > 0 ? requested.map(Number) : [366, 1096];
if (!existsSync(join(root, "tests/unit")) || shifts.some((days) => !(days > 0))) {
  console.error("Uso: node tools/future-clock.mjs <carpeta con tests/unit> [días...]");
  process.exit(2);
}

const projects = existsSync(join(root, "tests/acceptance"))
  ? ["--project", "unit", "--project", "acceptance"]
  : [];
const preload = new URL("./clock-shift.mjs", import.meta.url).href;
// Testigo: si el adelanto dejara de aplicarse dentro de las pruebas, esto saldría en rojo y no en verde.
const canary = join(root, "tests/unit/zz-future-clock.test.ts");
let failed = false;

for (const days of shifts) {
  console.log(`\n== ${folder}: reloj adelantado ${days} días`);
  const atLeast = Date.now() + (days - 1) * 86_400_000;
  writeFileSync(
    canary,
    `import { expect, it } from "vitest";

it("el reloj está adelantado", () => {
  expect(Date.now()).toBeGreaterThan(${atLeast});
  expect(new Date().getTime()).toBeGreaterThan(${atLeast});
});
`,
  );
  try {
    const run = spawnSync("npx", ["vitest", "run", ...projects], {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32",
      env: {
        ...process.env,
        CLOCK_SHIFT_DAYS: String(days),
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preload}`.trim(),
      },
    });
    failed ||= run.status !== 0;
  } finally {
    rmSync(canary, { force: true });
  }
}

process.exitCode = failed ? 1 : 0;
