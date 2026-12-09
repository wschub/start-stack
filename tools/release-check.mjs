// Comprobaciones previas a publicar en npm desde CI. Falla (código 1) y dice todo lo que no cuadra.
//
//   node tools/release-check.mjs vX.Y.Z      necesita git (con el tag y origin/main) y gh con GH_TOKEN y GH_REPO
//
// 0. El tag trae tools/release-check.mjs y tools/wait-for-npm.mjs (si no, es anterior al #60: error claro y pronto).
// 1. El tag es exactamente vX.Y.Z (un tag de prueba como v0.1.3-test no publica nada).
// 2. El commit del tag está en main.
// 3. cli/ y create-start-stack/ tienen en package.json la versión del tag, y create-start-stack exige ^esa versión
//    de start-stack (si no, quien lo instale podría recibir un start-stack anterior).
// 4. verify, cli CI, e2e y actionlint de ese commit, en main, terminaron en verde (cuenta la ejecución más reciente
//    de cada uno: un fallo ya repetido en verde no bloquea; un verde viejo no tapa un fallo nuevo).
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const REQUIRED_WORKFLOWS = ["verify", "cli CI", "e2e", "actionlint"];
const REQUIRED_TOOLS = ["tools/release-check.mjs", "tools/wait-for-npm.mjs"];
const MAIN_REF = process.env.MAIN_REF ?? "origin/main";

const [tag] = process.argv.slice(2);
const version = /^v(\d+\.\d+\.\d+)$/.exec(tag ?? "")?.[1];
if (version === undefined) {
  console.error(`El tag "${tag ?? ""}" no tiene la forma vX.Y.Z: no se publica.`);
  process.exit(1);
}

const problems = [];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

let sha = "";
try {
  sha = git("rev-parse", "--verify", `refs/tags/${tag}^{commit}`);
} catch {
  console.error(`El tag ${tag} no existe en este repositorio.`);
  process.exit(1);
}

// El ensayo a mano y la publicación usan el código del tag: uno anterior al #60 no trae estas herramientas.
const missingTools = REQUIRED_TOOLS.filter((path) => {
  try {
    git("cat-file", "-e", `${sha}:${path}`);
    return false;
  } catch {
    return true;
  }
});
if (missingTools.length > 0) {
  console.error(
    `El tag ${tag} no trae ${missingTools.join(" ni ")}: es anterior a las herramientas de publicación (#60). ` +
      "No se puede publicar ni ensayar con él (y un tag ya publicado no se mueve): usa un tag posterior.",
  );
  process.exit(1);
}

try {
  git("merge-base", "--is-ancestor", sha, MAIN_REF);
} catch {
  problems.push(`El commit del tag (${sha}) no está en main (${MAIN_REF}).`);
}

const manifest = (path) => {
  try {
    return JSON.parse(git("show", `${sha}:${path}`));
  } catch {
    problems.push(`No se puede leer ${path} en el commit ${sha}.`);
    return {};
  }
};
const cli = manifest("cli/package.json");
const create = manifest("create-start-stack/package.json");
for (const [path, manifestFile] of [
  ["cli/package.json", cli],
  ["create-start-stack/package.json", create],
]) {
  if (manifestFile.version !== version) {
    problems.push(
      `${path} tiene la versión ${manifestFile.version}; el tag ${tag} pide ${version}.`,
    );
  }
}
if (create.dependencies?.["start-stack"] !== `^${version}`) {
  problems.push(
    `create-start-stack depende de start-stack ${create.dependencies?.["start-stack"]}; debe ser ^${version}.`,
  );
}

let runs = [];
try {
  runs = JSON.parse(
    execFileSync(
      "gh",
      [
        "run",
        "list",
        "--commit",
        sha,
        "--branch",
        "main",
        "--event",
        "push",
        "--limit",
        "100",
        "--json",
        "workflowName,status,conclusion",
      ],
      { encoding: "utf8" },
    ),
  );
} catch (error) {
  problems.push(`No se pudo consultar el CI del commit ${sha}: ${String(error.message)}.`);
}
for (const name of REQUIRED_WORKFLOWS) {
  const latest = runs.find((run) => run.workflowName === name);
  if (latest === undefined) {
    problems.push(`No hay ninguna ejecución de "${name}" para el commit ${sha} en main.`);
  } else if (latest.status !== "completed") {
    problems.push(`"${name}" aún no ha terminado (${latest.status}): espera a que termine.`);
  } else if (latest.conclusion !== "success") {
    problems.push(`"${name}" terminó en ${latest.conclusion}, no en success.`);
  }
}

if (problems.length > 0) {
  console.error(`No se publica ${tag}:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `${tag}: commit ${sha} en main, versiones ${version} y ${REQUIRED_WORKFLOWS.join(", ")} en verde.`,
);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nsha=${sha}\n`);
}
