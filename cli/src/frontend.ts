import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { UserError } from "./errors.ts";
import type { ProjectOptions } from "./options.ts";
import { CLI_ROOT, type Tree } from "./template.ts";

type Auth = ProjectOptions["auth"];

/** Lo que se puede elegir en el paso `frontend` y el CLI sabe generar. */
export type Frontend = "none" | "react-vite" | "next";

export interface FrontendInfo {
  /** Cómo se nombra en los textos del proyecto generado. */
  label: string;
  /** Carpeta de la maqueta de referencia (en la raíz del repositorio de start-stack). */
  mockup: string;
  /** Carpeta del proyecto generado donde vive el frontend. */
  folder: string;
  /** Puerto del servidor de desarrollo; es también el origen que el backend admite por CORS. */
  port: number;
  /** Autenticaciones con las que se puede generar. */
  auths: readonly Auth[];
  /** La que trae la propia maqueta; las demás se aplican como una capa encima. */
  mockupAuth: Auth;
  bundler: string;
  /** Las tres variables de la configuración web de Firebase, en el `.env` del frontend. */
  firebaseSettings: readonly [apiKey: string, authDomain: string, projectId: string];
  /** Los pasos de su trabajo de CI, después de `npm ci`. */
  ciSteps: readonly string[];
  /** Tiene su propia imagen: un servicio `web` en el compose. */
  container?: boolean;
  /** Tiene servidor propio (Next.js): con Firebase, la API nace admitiendo también la cookie de sesión. */
  sessionCookie?: boolean;
  /** Tiene servidor propio (Next.js): comparte con la API el secreto que avala la IP real de cada persona. */
  proxySecret?: boolean;
}

const CI_QUALITY = ["npm run lint", "npm run format:check", "npm run typecheck", "npm test"];

export const FRONTEND_INFO: Record<Exclude<Frontend, "none">, FrontendInfo> = {
  "react-vite": {
    label: "React + Vite",
    mockup: "front-mockup",
    folder: "frontend",
    port: 5173,
    auths: ["jwt", "firebase"],
    mockupAuth: "jwt",
    bundler: "vite",
    firebaseSettings: [
      "VITE_FIREBASE_API_KEY",
      "VITE_FIREBASE_AUTH_DOMAIN",
      "VITE_FIREBASE_PROJECT_ID",
    ],
    ciSteps: [...CI_QUALITY, "npm run build"],
  },
  next: {
    label: "Next.js",
    mockup: "next-mockup",
    folder: "frontend",
    port: 3001,
    auths: ["firebase"],
    mockupAuth: "firebase",
    bundler: "turbopack",
    firebaseSettings: [
      "FIREBASE_WEB_API_KEY",
      "FIREBASE_WEB_AUTH_DOMAIN",
      "FIREBASE_WEB_PROJECT_ID",
    ],
    ciSteps: [
      ...CI_QUALITY,
      "npm run build:check",
      "npm run test:built",
      "npm audit --omit=dev --audit-level=high",
    ],
    container: true,
    sessionCookie: true,
    proxySecret: true,
  },
};

/** ¿Se puede generar ese frontend con esa autenticación? */
export const frontendSupports = (frontend: Frontend, auth: Auth): boolean =>
  frontend === "none" || FRONTEND_INFO[frontend].auths.includes(auth);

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

const FRONTEND_CI_JOB = ({ folder, ciSteps }: FrontendInfo) => `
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
${ciSteps.map((command) => `      - run: ${command}\n`).join("")}`;

/** Con contenedor propio, la CI también comprueba que la web arranca y enseña la entrada. */
function smokeWeb(ci: string, { port }: FrontendInfo): string {
  const before = /^ {6}- name: Registros de los contenedores/m;
  if (!before.test(ci)) throw new UserError("The template changed: ci.yml has no container logs.");
  return ci.replace(
    before,
    (step) => `      - name: Humo del contenedor de la web
        working-directory: .
        run: curl --fail --silent --show-error --output /dev/null --retry 30 --retry-delay 2 --retry-all-errors http://127.0.0.1:${port}/login
${step}`,
  );
}

/** El servicio `web` del compose. Sus variables llegan al arrancar: ninguna entra en la imagen. */
const webService = ({ folder, port }: FrontendInfo) => `
  web:
    profiles: ["app"]
    build:
      context: ./${folder}
    # Los datos de Firebase y el secreto compartido salen de ${folder}/.env y ${folder}/.env.local.
    env_file:
      - path: ./${folder}/.env
        required: false
      - path: ./${folder}/.env.local
        required: false
    environment:
      # Dentro de compose la API se llama \`api\`. Con otro WEB_PORT, cambia también CORS_ORIGINS en ${BACKEND_FOLDER}/.env.
      API_URL: http://api:3000
      APP_ORIGIN: http://localhost:\${WEB_PORT:-${port}}
    ports:
      - "127.0.0.1:\${WEB_PORT:-${port}}:${port}"
    depends_on:
      - api
`;

function addWebService(compose: string, info: FrontendInfo): string {
  if (!compose.includes("\nvolumes:\n"))
    throw new UserError("The template changed: docker-compose.yml has no volumes.");
  return compose.replace("\nvolumes:\n", () => `${webService(info)}\nvolumes:\n`);
}

/** Quita la imagen de la web, como `--no-docker` quita la de la API. */
function removeWebDocker(tree: Tree, folder: string): void {
  for (const file of ["Dockerfile", ".dockerignore"]) tree.delete(`${folder}/${file}`);
  for (const readme of ["README.md", "README.en.md"]) {
    edit(tree, `${folder}/${readme}`, (text) => text.replace(/^## Docker\n[\s\S]*?(?=^## )/m, ""));
  }
}

/** La regla de Dependabot sobre typescript en la plantilla, con las líneas de comentario que la preceden. */
const TYPESCRIPT_IGNORE =
  /(?: {6}#[^\n]*\n)* {6}- dependency-name: typescript\n {8}update-types: [^\n]*/;

function dependabot(text: string, frontendFolder: string, container: boolean): string {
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
  const docker = blocks.find((block) => /package-ecosystem: docker\b/.test(block));
  const image =
    container && docker
      ? `\n${docker.replace("    directory: /\n", `    directory: /${frontendFolder}\n`).trimEnd()}\n`
      : "";
  return `${mapped.join("\n").trimEnd()}\n\n${front.trimEnd()}${ignore}\n${image}`;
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

const README_NEXT: Record<"es" | "en", ReadmeParts> = {
  es: {
    setup: `Primero, los datos de tu proyecto de Firebase (el mismo en las dos carpetas):

| Archivo         | Qué rellenar                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------- |
| \`backend/.env\`  | \`FIREBASE_PROJECT_ID\`, \`FIREBASE_CLIENT_EMAIL\` y \`FIREBASE_PRIVATE_KEY\` (cuenta de servicio) |
| \`frontend/.env\` | \`FIREBASE_WEB_API_KEY\`, \`FIREBASE_WEB_AUTH_DOMAIN\` y \`FIREBASE_WEB_PROJECT_ID\` (app web)    |

La clave de la cuenta de servicio es secreta: solo va en \`backend/.env\`, que git ignora. De dónde sale cada dato:
[backend/README.md](backend/README.md#configurar-firebase). \`start-stack doctor\` avisa de lo que falte.

Ya vienen puestos \`SESSION_COOKIE_ENABLED=true\` y un \`PROXY_SECRET\` propio, el mismo en \`backend/.env\` y en
\`frontend/.env.local\`. Git ignora los dos archivos.

`,
    session: `## Sesión

El navegador solo habla con el servidor de Next.js. La sesión es la cookie \`__session\` (\`HttpOnly\`), y ese servidor es quien
llama a la API. En producción:

- \`APP_ORIGIN\` (frontend) es la dirección pública de la web, y tiene que estar en \`CORS_ORIGINS\` (API).
- Sirve la web por HTTPS y la API con \`NODE_ENV=production\`: así la cookie lleva \`Secure\`.
- Restringe la API key a tus dominios y añade el de la web a los dominios autorizados de Firebase.

> ⚠️ **Antes de desplegar, configura \`CLIENT_IP_HOPS\` en el frontend.** Viene en \`0\`: no se envía la IP de nadie y todas las
> personas comparten los límites de intentos, así que una sola puede agotarlos. Pon el número exacto de proxies que hay delante
> de la web. Con uno mayor, cualquiera puede inventarse su IP. Detalle: [frontend/README.md](frontend/README.md#variables).
`,
  },
  en: {
    setup: `First, the details of your Firebase project (the same one in both folders):

| File            | What to fill in                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------- |
| \`backend/.env\`  | \`FIREBASE_PROJECT_ID\`, \`FIREBASE_CLIENT_EMAIL\` and \`FIREBASE_PRIVATE_KEY\` (service account) |
| \`frontend/.env\` | \`FIREBASE_WEB_API_KEY\`, \`FIREBASE_WEB_AUTH_DOMAIN\` and \`FIREBASE_WEB_PROJECT_ID\` (web app)    |

The service account key is secret: it only goes in \`backend/.env\`, which git ignores. Where each value comes from:
[backend/README.en.md](backend/README.en.md#set-up-firebase). \`start-stack doctor\` warns about what is missing.

\`SESSION_COOKIE_ENABLED=true\` and a \`PROXY_SECRET\` of your own are already set, the same one in \`backend/.env\` and
\`frontend/.env.local\`. Git ignores both files.

`,
    session: `## Session

The browser only talks to the Next.js server. The session is the \`__session\` cookie (\`HttpOnly\`), and that server is the one
that calls the API. In production:

- \`APP_ORIGIN\` (frontend) is the web app's public address, and it must be in \`CORS_ORIGINS\` (API).
- Serve the web app over HTTPS and run the API with \`NODE_ENV=production\`: that makes the cookie \`Secure\`.
- Restrict the API key to your domains and add the web app's domain to the authorized domains in Firebase.

> ⚠️ **Before deploying, set \`CLIENT_IP_HOPS\` in the frontend.** It comes as \`0\`: nobody's IP is sent and everyone shares the
> attempt limits, so a single person can use them up. Set the exact number of proxies in front of the web app. With a higher
> one, anyone can make up their IP. Details: [frontend/README.en.md](frontend/README.en.md#variables).
`,
  },
};

/** README de la raíz de un proyecto con frontend: cómo está organizado, qué rellenar y cómo va la sesión. */
function rootReadme(
  locale: "es" | "en",
  {
    name,
    frontend,
    auth,
    docker,
  }: { name: string; frontend: Exclude<Frontend, "none">; auth: Auth; docker: boolean },
): string {
  const info = FRONTEND_INFO[frontend];
  const texts = info.sessionCookie
    ? README_NEXT
    : auth === "firebase"
      ? README_FIREBASE
      : README_JWT;
  const { setup, session } = texts[locale];
  const container = info.container === true && docker;
  const apiUrl = info.proxySecret ? "API_URL" : "VITE_API_URL";
  if (locale === "es") {
    return `# ${name}

> 🇬🇧 [English version](README.en.md)

Monorepo con una API (\`backend/\`) y su aplicación web (\`frontend/\`, ${info.label}). Cada carpeta es un
proyecto de npm independiente, con su propio \`README.md\`, su \`package-lock.json\` y su \`npm run verify\`.

| Carpeta     | Qué es                                    | Puerto |
| ----------- | ----------------------------------------- | ------ |
| \`backend/\`  | API Node.js + TypeScript (Express, Prisma) | 3000   |
| \`frontend/\` | Aplicación web ${info.label} + TypeScript  | ${info.port}   |

En la raíz viven lo que es de todo el repositorio: \`docker-compose.yml\` (Postgres y, con el perfil \`app\`, la API${container ? " y la web" : ""}),
los hooks de git (\`.husky/\`), la integración continua y Dependabot (\`.github/\`) y \`.scaffold.json\`, el manifiesto que
usan \`start-stack add module\`, \`start-stack add pattern\` y \`start-stack doctor\` (ejecútalos desde esta carpeta).
El \`.env\` de la API vive en \`backend/\`: para levantar ${container ? "las dos en contenedores" : "la API en contenedor"} usa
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
npm run dev            # web en http://localhost:${info.port}
\`\`\`

El backend admite por defecto el origen \`http://localhost:${info.port}\` (\`CORS_ORIGINS\`) y el frontend llama a
\`${apiUrl}\` (por defecto \`http://localhost:3000\`).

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

Monorepo with an API (\`backend/\`) and its web application (\`frontend/\`, ${info.label}). Each folder is an
independent npm project with its own \`README.md\`, \`package-lock.json\` and \`npm run verify\`.

| Folder      | What it is                                 | Port |
| ----------- | ------------------------------------------ | ---- |
| \`backend/\`  | Node.js + TypeScript API (Express, Prisma) | 3000 |
| \`frontend/\` | ${info.label} + TypeScript web application  | ${info.port} |

The root holds what belongs to the whole repository: \`docker-compose.yml\` (Postgres and, with the \`app\` profile, the
API${container ? " and the web app" : ""}), the git hooks (\`.husky/\`), continuous integration and Dependabot (\`.github/\`) and \`.scaffold.json\`, the manifest
that \`start-stack add module\`, \`start-stack add pattern\` and \`start-stack doctor\` use (run them from this folder).
The API's \`.env\` lives in \`backend/\`: to run ${container ? "both in containers" : "the API in a container"} use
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
npm run dev            # web at http://localhost:${info.port}
\`\`\`

By default the backend allows the origin \`http://localhost:${info.port}\` (\`CORS_ORIGINS\`) and the frontend calls
\`${apiUrl}\` (default \`http://localhost:3000\`).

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
  const withContainer = info.container === true && options.docker;
  const out: Tree = new Map();

  for (const [path, content] of backend) {
    if (!ROOT_FILES.has(path)) out.set(`${BACKEND_FOLDER}/${path}`, content);
  }
  for (const [path, content] of frontend) {
    if (path !== ".husky/pre-commit" && path !== ".husky/pre-push") {
      out.set(`${info.folder}/${path}`, content);
    }
  }

  if (info.container && !options.docker) removeWebDocker(out, info.folder);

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
        // Compilar la web de Next.js y probarla compilada tarda: al subir no se hace, lo hace la CI.
        info.container && hook === ".husky/pre-push"
          ? `cd ${BACKEND_FOLDER}\n${hookBody(backend, hook)}\n`
          : `cd ${BACKEND_FOLDER}\n${hookBody(backend, hook)}\ncd ../${info.folder}\n${hookBody(frontend, hook)}\n`,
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
  const rootCompose = withContainer ? addWebService(compose, info) : compose;
  out.set(
    "docker-compose.yml",
    Buffer.from(
      rootCompose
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
    Buffer.from(
      `${(withContainer ? smokeWeb(backendCi(ci), info) : backendCi(ci)).trimEnd()}\n${FRONTEND_CI_JOB(info)}`,
    ),
  );
  const bot = backend.get(".github/dependabot.yml")?.toString("utf8");
  if (bot === undefined) throw new UserError("The template changed: dependabot.yml is missing.");
  out.set(
    ".github/dependabot.yml",
    Buffer.from(dependabot(bot, info.folder, info.container === true && options.docker)),
  );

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
    bundler: info.bundler,
    testing: { levels: ["unit"], runner: "vitest" },
  });
  out.set(".scaffold.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));

  out.set(".gitignore", Buffer.from("node_modules\n.DS_Store\n"));
  out.set("README.md", Buffer.from(rootReadme("es", options)));
  out.set("README.en.md", Buffer.from(rootReadme("en", options)));
  return out;
}
