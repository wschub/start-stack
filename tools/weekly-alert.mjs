// Aviso de la ejecución semanal: abre una incidencia o, si ya hay una abierta, la comenta (no una por lunes).
//
//   node tools/weekly-alert.mjs <workflow>      necesita gh, GH_TOKEN con issues: write y RUN_URL
//
// Cada workflow tiene su incidencia: los tres corren por separado y compartir una permitiría abrirla dos veces.
// Si se cierra a mano, el siguiente fallo abre otra.
import { execFileSync } from "node:child_process";

const [workflow] = process.argv.slice(2);
const runUrl = process.env.RUN_URL;
if (!workflow || !runUrl) {
  console.error("Uso: RUN_URL=... node tools/weekly-alert.mjs <workflow>");
  process.exit(2);
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const title = `La ejecución semanal de ${workflow} está en rojo`;

// Solo las que abrió este aviso: el repositorio es público y cualquiera puede usar el mismo título.
const open = JSON.parse(
  gh(
    "issue",
    "list",
    "--state",
    "open",
    "--author",
    "app/github-actions",
    "--limit",
    "100",
    "--json",
    "number,title",
  ),
);
const existing = open.find((issue) => issue.title === title);

if (existing) {
  gh("issue", "comment", String(existing.number), "--body", `Ha vuelto a fallar: ${runUrl}`);
  console.log(`Incidencia #${existing.number} actualizada.`);
} else {
  const body = `Falló la ejecución semanal de \`${workflow}\`: ${runUrl}

Corre sin que nadie haya cambiado nada, así que lo habitual es una prueba que depende de la fecha, un aviso
nuevo de dependencias o un cambio fuera del repositorio. Los fallos siguientes se anotan aquí como comentarios.`;
  console.log(gh("issue", "create", "--title", title, "--body", body));
}
