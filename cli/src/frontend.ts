import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { UserError } from "./errors.ts";
import type { ProjectOptions } from "./options.ts";
import { CLI_ROOT, type Tree } from "./template.ts";

/** Lo que se puede elegir en el paso `frontend` y el CLI sabe generar. */
export type Frontend = "none" | "react-vite";

export interface FrontendInfo {
  /** Carpeta de la maqueta de referencia (en la raíz del repositorio de start-stack). */
  mockup: string;
  /** Carpeta del proyecto generado donde vive el frontend. */
  folder: string;
  /** Puerto del servidor de desarrollo; es también el origen que el backend admite por CORS. */
  port: number;
  /** Tiene servidor propio (Next.js): con Firebase, la API nace admitiendo también la cookie de sesión. */
  sessionCookie?: boolean;
  /** Tiene servidor propio (Next.js): comparte con la API el secreto que avala la IP real de cada persona. */
  proxySecret?: boolean;
}

export const FRONTEND_INFO: Record<Exclude<Frontend, "none">, FrontendInfo> = {
  "react-vite": { mockup: "front-mockup", folder: "frontend", port: 5173 },
};

/** Carpeta del backend en un proyecto con frontend. Sin frontend, el proyecto es plano (`"."`). */
export const BACKEND_FOLDER = "backend";

const isText = (content: Buffer): boolean => !content.includes(0);

function walk(dir: string, root: string, tree: Tree): void {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, root, tree);
    else tree.set(relative(root, path).split(sep).join("/"), readFileSync(path));
  }
}

/**
 * Plantilla del frontend: en el paquete publicado, `templates/<carpeta de la maqueta>`; en el repositorio, los
 * archivos versionados de la maqueta (igual que `readTemplate` con los backends).
 */
export function readFrontendTemplate(frontend: Exclude<Frontend, "none">): Tree {
  const info = FRONTEND_INFO[frontend];
  const packaged = join(CLI_ROOT, "templates", info.mockup);
  const tree: Tree = new Map();
  if (existsSync(packaged)) {
    walk(packaged, packaged, tree);
    return tree;
  }
  const mockup = join(CLI_ROOT, "..", info.mockup);
  if (!existsSync(mockup)) {
    throw new UserError(`The ${frontend} template is not available in this installation.`);
  }
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: mockup,
    maxBuffer: 64 * 1024 * 1024,
  });
  for (const file of listed.toString("utf8").split("\0")) {
    if (file === "") continue;
    const path = join(mockup, file);
    if (existsSync(path)) tree.set(file, readFileSync(path));
  }
  return tree;
}

function replaceAll(text: string, from: string, to: string): string {
  return text.split(from).join(to);
}

function edit(tree: Tree, path: string, change: (text: string) => string): void {
  const content = tree.get(path);
  if (!content) throw new UserError(`The template changed: ${path} is missing.`);
  tree.set(path, Buffer.from(change(content.toString("utf8"))));
}

/** El frontend como proyecto propio: renombrado y con los hooks de git sin la carpeta de la maqueta. */
export function renderFrontend(template: Tree, options: { name: string; mockup: string }): Tree {
  const tree: Tree = new Map();
  for (const [path, content] of template) {
    const target = path.replace(/(^|\/)_gitignore$/, "$1.gitignore");
    // El lockfile solo lleva el nombre; en el resto, los hashes de integridad no se tocan.
    tree.set(
      target,
      isText(content) && path !== "package-lock.json"
        ? Buffer.from(replaceAll(content.toString("utf8"), options.mockup, options.name))
        : isText(content)
          ? Buffer.from(
              replaceAll(
                content.toString("utf8"),
                `"name": "${options.mockup}"`,
                `"name": "${options.name}"`,
              ),
            )
          : content,
    );
  }
  edit(tree, "package.json", (text) => text.replace(/"prepare": "[^"]*"/, '"prepare": "husky"'));
  for (const hook of [".husky/pre-commit", ".husky/pre-push"]) {
    edit(tree, hook, (text) => text.replace(/^cd .*\r?\n/m, ""));
  }
  const example = tree.get(".env.example")?.toString("utf8");
  if (example !== undefined) tree.set(".env", Buffer.from(example));
  return tree;
}

/** Texto del hook de git: lo que queda después de quitar `cd <carpeta>`. */
function hookBody(tree: Tree, hook: string): string {
  const text = tree.get(hook)?.toString("utf8");
  if (text === undefined) throw new UserError(`The template changed: ${hook} is missing.`);
  return text.replace(/^cd .*\r?\n/m, "").trim();
}

const ROOT_FILES = new Set([
  ".github/workflows/ci.yml",
  ".github/dependabot.yml",
  ".husky/pre-commit",
  ".husky/pre-push",
  "docker-compose.yml",
  ".scaffold.json",
]);

function backendCi(text: string): string {
  const withDefaults = text.replace(
    /\nenv:\n/,
    `\ndefaults:\n  run:\n    working-directory: ${BACKEND_FOLDER}\n\nenv:\n`,
  );
  return (
    withDefaults
      .replace("node-version-file: .nvmrc", `node-version-file: ${BACKEND_FOLDER}/.nvmrc`)
      .replaceAll(
        "cache-dependency-path: package-lock.json",
        `cache-dependency-path: ${BACKEND_FOLDER}/package-lock.json`,
      )
      // Los pasos de Docker usan el compose, que está en la raíz. Por el principio del nombre: el resto cambia
      // entre la plantilla jwt y la de Firebase.
      .replace(
        /^ {6}- name: (?:Construir las imágenes|Humo del contenedor|Registros de los contenedores).*\n/gm,
        "$&        working-directory: .\n",
      )
  );
}

const FRONTEND_CI_JOB = (folder: string) => `
  frontend:
    name: Frontend (calidad, pruebas y compilación)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    defaults:
      run:
        working-directory: ${folder}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: ${folder}/.nvmrc
          cache: npm
          cache-dependency-path: ${folder}/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm run format:check
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
`;

/** La regla de Dependabot sobre typescript en la plantilla, con las líneas de comentario que la preceden. */
const TYPESCRIPT_IGNORE =
  /(?: {6}#[^\n]*\n)* {6}- dependency-name: typescript\n {8}update-types: [^\n]*/;

function dependabot(text: string, frontendFolder: string): string {
  // Cada ecosistema de npm y de Docker mira dentro de su carpeta; las acciones de GitHub, la raíz.
  const blocks = text.split(/\n(?= {2}- package-ecosystem: )/);
  const mapped = blocks.map((block) =>
    /package-ecosystem: (npm|docker)\b/.test(block)
      ? block.replace("    directory: /\n", `    directory: /${BACKEND_FOLDER}\n`)
      : block,
  );
  const npm = blocks.find((block) => /package-ecosystem: npm\b/.test(block));
  if (npm === undefined)
    throw new UserError("The template changed: dependabot.yml has no npm entry.");
  const front = npm
    .replace(`    directory: /${BACKEND_FOLDER}\n`, `    directory: /${frontendFolder}\n`)
    .replace("    directory: /\n", `    directory: /${frontendFolder}\n`)
    // Las reglas "ignore" son del backend; la de typescript (con su comentario) vale también para el frontend.
    .replace(/\n {4}ignore:[\s\S]*$/, "");
  const typescript = TYPESCRIPT_IGNORE.exec(npm)?.[0];
  const ignore = typescript ? `\n    ignore:\n${typescript}` : "";
  return `${mapped.join("\n").trimEnd()}\n\n${front.trimEnd()}${ignore}\n`;
}

interface ReadmeParts {
  /** Lo que hay que rellenar antes de arrancar (vacío si nada). */
  setup: string;
  /** Cómo viaja la sesión y qué exige al desplegar. */
  session: string;
}

const README_JWT: Record<"es" | "en", ReadmeParts> = {
  es: {
    setup: "",
    session: `## Cookies y proxy

El refresh token viaja en una cookie \`HttpOnly\` con \`SameSite=Strict\` y \`Path=/auth\`. Dos consecuencias:

- **En producción, el frontend y la API deben compartir sitio** (el mismo dominio registrable, p. ej.
  \`app.ejemplo.com\` y \`api.ejemplo.com\`). Con sitios distintos, el navegador no enviaría la cookie y la sesión no se
  podría renovar. \`localhost:5173\` y \`localhost:3000\` son el mismo sitio, por eso funciona en desarrollo.
- **El proxy de Vite (\`VITE_API_URL=/api\`) no sirve para las rutas de sesión**: la cookie solo viaja a rutas que
  empiezan por \`/auth\`, y por el proxy serían \`/api/auth\`. Úsalo solo si no necesitas el refresh en desarrollo.
`,
  },
  en: {
    setup: "",
    session: `## Cookies and proxy

The refresh token travels in an \`HttpOnly\` cookie with \`SameSite=Strict\` and \`Path=/auth\`. Two consequences:

- **In production the frontend and the API must share a site** (the same registrable domain, e.g.
  \`app.example.com\` and \`api.example.com\`). With different sites the browser would not send the cookie and the
  session could not be renewed. \`localhost:5173\` and \`localhost:3000\` are the same site, which is why it works in
  development.
- **The Vite proxy (\`VITE_API_URL=/api\`) does not work for the session routes**: the cookie is only sent to paths
  that start with \`/auth\`, and through the proxy they would be \`/api/auth\`. Use it only if you do not need the refresh
  in development.
`,
  },
};

const README_FIREBASE: Record<"es" | "en", ReadmeParts> = {
  es: {
    setup: `Primero, los datos de tu proyecto de Firebase (el mismo en las dos carpetas):

| Archivo         | Qué rellenar                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------- |
| \`backend/.env\`  | \`FIREBASE_PROJECT_ID\`, \`FIREBASE_CLIENT_EMAIL\` y \`FIREBASE_PRIVATE_KEY\` (cuenta de servicio) |
| \`frontend/.env\` | \`VITE_FIREBASE_API_KEY\`, \`VITE_FIREBASE_AUTH_DOMAIN\` y \`VITE_FIREBASE_PROJECT_ID\` (app web) |

La clave de la cuenta de servicio es secreta: solo va en \`backend/.env\`, que git ignora. De dónde sale cada dato:
[backend/README.md](backend/README.md#configurar-firebase). \`start-stack doctor\` avisa de lo que falte.

`,
    session: `## Sesión

La sesión es del SDK de Firebase, en el navegador; la API recibe el ID token en \`Authorization\`. No hay cookies, así que
el frontend y la API pueden estar en sitios distintos. En producción:

- Añade el origen del frontend a \`CORS_ORIGINS\` en la API y su dominio a los dominios autorizados de Firebase.
- Restringe la API key a tus dominios. Detalle: [frontend/README.md](frontend/README.md#sesión-con-firebase).
`,
  },
  en: {
    setup: `First, the details of your Firebase project (the same one in both folders):

| File            | What to fill in                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------- |
| \`backend/.env\`  | \`FIREBASE_PROJECT_ID\`, \`FIREBASE_CLIENT_EMAIL\` and \`FIREBASE_PRIVATE_KEY\` (service account) |
| \`frontend/.env\` | \`VITE_FIREBASE_API_KEY\`, \`VITE_FIREBASE_AUTH_DOMAIN\` and \`VITE_FIREBASE_PROJECT_ID\` (web app) |

The service account key is secret: it only goes in \`backend/.env\`, which git ignores. Where each value comes from:
[backend/README.en.md](backend/README.en.md#set-up-firebase). \`start-stack doctor\` warns about what is missing.

`,
    session: `## Session

The Firebase SDK keeps the session in the browser; the API receives the ID token in \`Authorization\`. There are no
cookies, so the frontend and the API can live on different sites. In production:

- Add the frontend's origin to \`CORS_ORIGINS\` in the API and its domain to the authorized domains in Firebase.
- Restrict the API key to your domains. Details: [frontend/README.en.md](frontend/README.en.md#session-with-firebase).
`,
  },
};

/** README de la raíz de un proyecto con frontend: cómo está organizado, qué rellenar y cómo va la sesión. */
function rootReadme(name: string, locale: "es" | "en", auth: ProjectOptions["auth"]): string {
  const { setup, session } = (auth === "firebase" ? README_FIREBASE : README_JWT)[locale];
  if (locale === "es") {
    return `# ${name}

> 🇬🇧 [English version](README.en.md)

Monorepo con una API (\`backend/\`) y su aplicación web (\`frontend/\`, React + Vite). Cada carpeta es un
proyecto de npm independiente, con su propio \`README.md\`, su \`package-lock.json\` y su \`npm run verify\`.

| Carpeta     | Qué es                                    | Puerto |
| ----------- | ----------------------------------------- | ------ |
| \`backend/\`  | API Node.js + TypeScript (Express, Prisma) | 3000   |
| \`frontend/\` | Aplicación web React + Vite + TypeScript  | 5173   |

En la raíz viven lo que es de todo el repositorio: \`docker-compose.yml\` (Postgres y, con el perfil \`app\`, la API),
los hooks de git (\`.husky/\`), la integración continua y Dependabot (\`.github/\`) y \`.scaffold.json\`, el manifiesto que
usan \`start-stack add module\`, \`start-stack add pattern\` y \`start-stack doctor\` (ejecútalos desde esta carpeta).
El \`.env\` de la API vive en \`backend/\`: para levantar la API en contenedor usa
\`docker compose --env-file backend/.env --profile app up --build\`.

## Puesta en marcha

${setup}\`\`\`bash
docker compose --env-file backend/.env up -d --wait postgres
cd backend && npm ci && npm run db:generate && npm run db:migrate && npm run admin:create
npm run dev            # API en http://localhost:3000
\`\`\`

En otra terminal:

\`\`\`bash
cd frontend && npm ci
npm run dev            # web en http://localhost:5173
\`\`\`

El backend admite por defecto el origen \`http://localhost:5173\` (\`CORS_ORIGINS\`) y el frontend llama a
\`VITE_API_URL\` (por defecto \`http://localhost:3000\`).

${session}
## Calidad

\`\`\`bash
(cd backend && npm run verify)    # lint, formato, tipos y todas las pruebas (necesita Docker)
(cd frontend && npm run verify)   # lint, formato, tipos, pruebas y compilación
\`\`\`
`;
  }
  return `# ${name}

> 🇪🇸 [Versión en español](README.md)

Monorepo with an API (\`backend/\`) and its web application (\`frontend/\`, React + Vite). Each folder is an
independent npm project with its own \`README.md\`, \`package-lock.json\` and \`npm run verify\`.

| Folder      | What it is                                 | Port |
| ----------- | ------------------------------------------ | ---- |
| \`backend/\`  | Node.js + TypeScript API (Express, Prisma) | 3000 |
| \`frontend/\` | React + Vite + TypeScript web application  | 5173 |

The root holds what belongs to the whole repository: \`docker-compose.yml\` (Postgres and, with the \`app\` profile, the
API), the git hooks (\`.husky/\`), continuous integration and Dependabot (\`.github/\`) and \`.scaffold.json\`, the manifest
that \`start-stack add module\`, \`start-stack add pattern\` and \`start-stack doctor\` use (run them from this folder).
The API's \`.env\` lives in \`backend/\`: to run the API in a container use
\`docker compose --env-file backend/.env --profile app up --build\`.

## Getting started

${setup}\`\`\`bash
docker compose --env-file backend/.env up -d --wait postgres
cd backend && npm ci && npm run db:generate && npm run db:migrate && npm run admin:create
npm run dev            # API at http://localhost:3000
\`\`\`

In another terminal:

\`\`\`bash
cd frontend && npm ci
npm run dev            # web at http://localhost:5173
\`\`\`

By default the backend allows the origin \`http://localhost:5173\` (\`CORS_ORIGINS\`) and the frontend calls
\`VITE_API_URL\` (default \`http://localhost:3000\`).

${session}
## Quality

\`\`\`bash
(cd backend && npm run verify)    # lint, format, types and all the tests (needs Docker)
(cd frontend && npm run verify)   # lint, format, types, tests and build
\`\`\`
`;
}

function setVariables(text: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((env, [name, value]) => {
    const line = new RegExp(`^${name}=.*$`, "m");
    if (!line.test(env)) throw new UserError(`The template changed: .env has no ${name}.`);
    return env.replace(line, `${name}=${value}`);
  }, text);
}

/** El `.env` del backend, ajustado a su frontend: su origen de desarrollo y, si la usa, la cookie de sesión. */
export function backendEnvFor(
  text: string,
  info: FrontendInfo,
  auth: ProjectOptions["auth"],
): string {
  return setVariables(text, {
    CORS_ORIGINS: `http://localhost:${info.port}`,
    ...(info.sessionCookie && auth === "firebase" ? { SESSION_COOKIE_ENABLED: "true" } : {}),
  });
}

/** Sin `NEXT_PUBLIC_` ni `VITE_`: con esos prefijos acabaría en el JavaScript que descarga el navegador. */
export const PROXY_SECRET_VARIABLE = "PROXY_SECRET";

/**
 * Escribe el mismo secreto en los dos lados, solo si el frontend tiene servidor propio (Next.js): en `.env` del backend y en
 * `.env.local` del frontend. Git ignora los dos. Los `.env.example`, que sí se versionan, llevan la variable vacía.
 */
export function shareProxySecret(tree: Tree, info: FrontendInfo, secret: string): void {
  if (!info.proxySecret) return;
  edit(tree, `${BACKEND_FOLDER}/.env`, (text) =>
    setVariables(text, { [PROXY_SECRET_VARIABLE]: secret }),
  );
  tree.set(`${info.folder}/.env.local`, Buffer.from(`${PROXY_SECRET_VARIABLE}=${secret}\n`));
}

/**
 * Junta el backend (ya renderizado como proyecto plano) y el frontend en un solo repositorio: cada uno en su
 * carpeta; en la raíz, el manifiesto, los hooks, la CI, Dependabot y el compose. Función pura sobre árboles.
 */
export function composeMonorepo(
  backend: Tree,
  frontend: Tree,
  options: {
    name: string;
    frontend: Exclude<Frontend, "none">;
    auth: ProjectOptions["auth"];
    docker: boolean;
    /** Secreto propio del proyecto para los frontends con servidor. */
    proxySecret: string;
  },
): Tree {
  const info = FRONTEND_INFO[options.frontend];
  const out: Tree = new Map();

  for (const [path, content] of backend) {
    if (!ROOT_FILES.has(path)) out.set(`${BACKEND_FOLDER}/${path}`, content);
  }
  for (const [path, content] of frontend) {
    if (path !== ".husky/pre-commit" && path !== ".husky/pre-push") {
      out.set(`${info.folder}/${path}`, content);
    }
  }

  // Los dos proyectos instalan los hooks de la raíz (el repositorio es uno solo).
  for (const folder of [BACKEND_FOLDER, info.folder]) {
    edit(out, `${folder}/package.json`, (text) =>
      text.replace(/"prepare": "[^"]*"/, '"prepare": "cd .. && husky || true"'),
    );
  }
  for (const file of [".env.example", ".env"]) {
    edit(out, `${BACKEND_FOLDER}/${file}`, (text) => backendEnvFor(text, info, options.auth));
  }
  shareProxySecret(out, info, options.proxySecret);

  for (const hook of [".husky/pre-commit", ".husky/pre-push"]) {
    out.set(
      hook,
      Buffer.from(
        `cd ${BACKEND_FOLDER}\n${hookBody(backend, hook)}\ncd ../${info.folder}\n${hookBody(frontend, hook)}\n`,
      ),
    );
  }

  // Los comandos de Docker del backend se lanzan desde la raíz, y compose no lee solo backend/.env.
  for (const [file, note] of [
    [
      "README.md",
      "Ejecuta estos comandos desde la raíz del repositorio: el `.env` de la API vive en `backend/`.",
    ],
    [
      "README.en.md",
      "Run these commands from the repository root: the API's `.env` lives in `backend/`.",
    ],
  ] as const) {
    edit(out, `${BACKEND_FOLDER}/${file}`, (text) =>
      text
        .replace("## Docker\n\n", `## Docker\n\n${note}\n\n`)
        .replaceAll(
          "docker compose --profile app",
          `docker compose --env-file ${BACKEND_FOLDER}/.env --profile app`,
        ),
    );
  }

  const compose = backend.get("docker-compose.yml")?.toString("utf8");
  if (compose === undefined)
    throw new UserError("The template changed: docker-compose.yml is missing.");
  out.set(
    "docker-compose.yml",
    Buffer.from(
      compose
        .replaceAll("      context: .\n", `      context: ./${BACKEND_FOLDER}\n`)
        // El .env vive en backend/ y compose interpola el archivo entero en todos los comandos: con `:?`
        // fallarían hasta `down` y `ps` sin --env-file. La API ya se niega a arrancar sin el secreto.
        .replace(
          /^( +)JWT_ACCESS_SECRET: \$\{JWT_ACCESS_SECRET:\?[^}]*\}$/m,
          (_line, indent: string) =>
            [
              `# Sale de ${BACKEND_FOLDER}/.env: docker compose --env-file ${BACKEND_FOLDER}/.env --profile app up --build`,
              "# Sin él la API no arranca. No se exige aquí para que down y ps funcionen sin --env-file.",
              "JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:-}",
            ]
              .map((line) => `${indent}${line}`)
              .join("\n"),
        ),
    ),
  );

  const ci = backend.get(".github/workflows/ci.yml")?.toString("utf8");
  if (ci === undefined) throw new UserError("The template changed: ci.yml is missing.");
  out.set(
    ".github/workflows/ci.yml",
    Buffer.from(`${backendCi(ci).trimEnd()}\n${FRONTEND_CI_JOB(info.folder)}`),
  );
  const bot = backend.get(".github/dependabot.yml")?.toString("utf8");
  if (bot === undefined) throw new UserError("The template changed: dependabot.yml is missing.");
  out.set(".github/dependabot.yml", Buffer.from(dependabot(bot, info.folder)));

  const manifestText = backend.get(".scaffold.json")?.toString("utf8");
  if (manifestText === undefined)
    throw new UserError("The template changed: .scaffold.json is missing.");
  const manifest = JSON.parse(manifestText) as { apps: Record<string, unknown>[] };
  const [api] = manifest.apps;
  if (api === undefined) throw new UserError("The template changed: .scaffold.json has no apps.");
  api["path"] = BACKEND_FOLDER;
  manifest.apps.push({
    name: "web",
    kind: "frontend",
    path: info.folder,
    language: "node",
    framework: options.frontend,
    bundler: "vite",
    testing: { levels: ["unit"], runner: "vitest" },
  });
  out.set(".scaffold.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));

  out.set(".gitignore", Buffer.from("node_modules\n.DS_Store\n"));
  out.set("README.md", Buffer.from(rootReadme(options.name, "es", options.auth)));
  out.set("README.en.md", Buffer.from(rootReadme(options.name, "en", options.auth)));
  return out;
}
