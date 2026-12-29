import { parseEnv } from "node:util";
import type { EnvFile } from "./variants/firebase.ts";

const DEFAULT_API_PORT = "3000";
const DEFAULT_WEB_PORT = 5173;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export interface ConnectionFiles {
  web: EnvFile & { local: string | undefined };
  api: EnvFile;
  /** `vite.config.ts`, de donde sale el puerto de la web en desarrollo. */
  viteConfig: string | undefined;
}

/** Puerto de `server.port`; si no se reconoce, el que trae la plantilla. */
function webPort(viteConfig: string | undefined): number {
  const port = /\bserver\s*:\s*\{[^}]*?\bport\s*:\s*(\d+)/.exec(viteConfig ?? "")?.[1];
  return port === undefined ? DEFAULT_WEB_PORT : Number(port);
}

/**
 * ¿Se pueden hablar la web y la API en local? Que `VITE_API_URL` llegue al puerto de la API y que `CORS_ORIGINS`
 * admita el origen de la web: si no, el navegador bloquea las peticiones y la web solo dice que no hay conexión.
 * Con una API desplegada no se mira nada: su configuración no está en este `.env`. No imprime los valores.
 */
export function connectionWarnings({ web, api, viteConfig }: ConnectionFiles): string[] {
  // Sin el .env de la API no se sabe qué usa: en CI o en un servidor puede venir del entorno.
  if (api.content === undefined) return [];
  // En Vite, .env.local manda sobre .env.
  const webEnv = { ...parseEnv(web.content ?? ""), ...parseEnv(web.local ?? "") };
  const apiEnv = parseEnv(api.content);
  const value = webEnv["VITE_API_URL"]?.trim() || `http://localhost:${DEFAULT_API_PORT}`;
  // Una ruta (`/api`) pasa por el mismo origen: ni puerto que comparar ni CORS.
  if (value.startsWith("/")) return [];

  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !["http:", "https:"].includes(url.protocol)) {
    return [
      `VITE_API_URL in ${web.path} is not an http(s) URL or a path such as /api: the web application cannot reach the API.`,
    ];
  }
  if (!LOCAL_HOSTS.includes(url.hostname)) return [];

  const warnings: string[] = [];
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  // PORT es el de `npm run dev`; API_PORT, el del contenedor.
  const apiPorts = [apiEnv["PORT"]?.trim() || DEFAULT_API_PORT, apiEnv["API_PORT"]?.trim()];
  if (!apiPorts.includes(port)) {
    warnings.push(
      `VITE_API_URL in ${web.path} uses port ${port}, but PORT in ${api.path} is ${apiPorts[0]}: the web application will not reach the API.`,
    );
  }
  const origin = `http://localhost:${webPort(viteConfig)}`;
  const allowed = (apiEnv["CORS_ORIGINS"] ?? "").split(",").map((entry) => entry.trim());
  if (!allowed.includes(origin)) {
    warnings.push(
      `CORS_ORIGINS in ${api.path} does not include ${origin}, where the web application runs in development: the browser will block its requests.`,
    );
  }
  return warnings;
}

/**
 * Lo mismo con un frontend que tiene servidor propio (Next.js): su servidor llama a la API, y toda escritura exige que
 * `APP_ORIGIN` esté en `CORS_ORIGINS`. Además, sin la cookie de sesión nadie puede entrar. No imprime los valores.
 */
export function serverConnectionWarnings({
  web,
  api,
}: Pick<ConnectionFiles, "web" | "api">): string[] {
  if (api.content === undefined || (web.content ?? web.local) === undefined) return [];
  const webEnv = { ...parseEnv(web.content ?? ""), ...parseEnv(web.local ?? "") };
  const apiEnv = parseEnv(api.content);
  const value = webEnv["API_URL"]?.trim() ?? "";
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !["http:", "https:"].includes(url.protocol)) {
    return [`API_URL in ${web.path} is not an http(s) URL: the web application will not start.`];
  }
  // Una API desplegada no usa este `.env`.
  if (!LOCAL_HOSTS.includes(url.hostname)) return [];

  const warnings: string[] = [];
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const apiPorts = [apiEnv["PORT"]?.trim() || DEFAULT_API_PORT, apiEnv["API_PORT"]?.trim()];
  if (!apiPorts.includes(port)) {
    warnings.push(
      `API_URL in ${web.path} uses port ${port}, but PORT in ${api.path} is ${apiPorts[0]}: the web application will not reach the API.`,
    );
  }
  if (apiEnv["SESSION_COOKIE_ENABLED"]?.trim() !== "true") {
    warnings.push(
      `SESSION_COOKIE_ENABLED in ${api.path} is not true: nobody will be able to sign in to the web application.`,
    );
  }
  const origin = webEnv["APP_ORIGIN"]?.trim() ?? "";
  const allowed = (apiEnv["CORS_ORIGINS"] ?? "").split(",").map((entry) => entry.trim());
  if (origin === "") {
    warnings.push(`APP_ORIGIN is empty in ${web.path}: the web application will not start.`);
  } else if (!allowed.includes(origin)) {
    warnings.push(
      `CORS_ORIGINS in ${api.path} does not include the APP_ORIGIN of ${web.path}: the API will reject every change made from the web application.`,
    );
  }
  return warnings;
}

const MIN_PROXY_SECRET = 43;

/**
 * El secreto con el que el servidor del frontend (Next.js) avala la IP de cada persona. `web` es `undefined` si el
 * proyecto no tiene uno. Si falta o no coincide, nada se rompe: todos comparten los límites de intentos, y por eso
 * conviene decirlo. No imprime los valores.
 */
export function proxySecretWarnings({
  web,
  api,
}: {
  web: EnvFile | undefined;
  api: EnvFile;
}): string[] {
  if (api.content === undefined) return [];
  const secret = parseEnv(api.content)["PROXY_SECRET"] ?? "";
  if (secret !== "" && secret.length < MIN_PROXY_SECRET) {
    return [
      `PROXY_SECRET in ${api.path} is too short, so the API will not start: use at least 32 random bytes (openssl rand -base64 32).`,
    ];
  }
  if (web?.content === undefined) return [];
  const webEnv = parseEnv(web.content);
  const exposed = Object.keys(webEnv).find(
    (name) =>
      name.startsWith("NEXT_PUBLIC_") &&
      (name.endsWith("PROXY_SECRET") || (secret !== "" && webEnv[name] === secret)),
  );
  if (exposed !== undefined) {
    return [
      `${exposed} in ${web.path} is public: NEXT_PUBLIC_ variables end up in the browser. Remove it, use PROXY_SECRET, and generate a new secret.`,
    ];
  }
  const shared = webEnv["PROXY_SECRET"] ?? "";
  if (secret === shared && secret !== "") return [];
  const problem =
    secret === "" || shared === ""
      ? `PROXY_SECRET is empty in ${secret === "" ? api.path : web.path}`
      : `PROXY_SECRET is not the same in ${api.path} and ${web.path}`;
  return [`${problem}: everyone will share the same attempt limits.`];
}
