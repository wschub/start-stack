import "server-only";
import type { MeResponse } from "@/lib/api/types";
import { isLanguage, LANGUAGE_COOKIE, languageCookie, pickLanguage } from "@/i18n";
import { ApiUnavailable, callApi, type Credential, isToken } from "./api";
import { API_ROUTES, type ApiRoute, targetFor } from "./api-routes";
import { env } from "./env";
import { checkOrigin } from "./origin";
import { type FieldIssue, readBody } from "./read-body";
import { SESSION_COOKIE } from "./session";

/** De la respuesta de la API solo vuelven estas cabeceras, el estado, el JSON y la cookie de sesión. */
const RETURNED_HEADERS = ["retry-after", "x-request-id"];

function reply(status: number, body: string | null, headers: [string, string][] = []): Response {
  const response = new Response(body, { status, headers: { "Cache-Control": "no-store" } });
  if (body !== null) {
    response.headers.set(
      "Content-Type",
      status >= 400 ? "application/problem+json" : "application/json",
    );
  }
  for (const [name, value] of headers) response.headers.append(name, value);
  return response;
}

const problem = (
  status: number,
  code: string,
  headers?: [string, string][],
  errors?: FieldIssue[],
) => reply(status, JSON.stringify({ type: "about:blank", status, code, errors }), headers);

function cookieOf(headers: Headers, name: string): string | undefined {
  for (const pair of (headers.get("cookie") ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at !== -1 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

const BEARER = /^Bearer\s+(\S+)$/i;

function credentialOf(route: ApiRoute, headers: Headers): Credential {
  if (route.credential === "bearer") {
    const bearer = BEARER.exec(headers.get("authorization") ?? "")?.[1];
    return isToken(bearer) ? { bearer } : undefined;
  }
  const session = cookieOf(headers, SESSION_COOKIE);
  return isToken(session) ? { session } : undefined;
}

/** Borra la cookie de este navegador sin contar con la API. */
function endedSession(): Response {
  const secure = new URL(env().APP_ORIGIN).protocol === "https:" ? "; Secure" : "";
  const expired = `${SESSION_COOKIE}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly${secure}; SameSite=Lax`;
  return reply(204, null, [["Set-Cookie", expired]]);
}

async function toBrowser(response: Response): Promise<Response> {
  const headers: [string, string][] = response.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
    .map((cookie) => ["Set-Cookie", cookie]);
  for (const name of RETURNED_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) headers.push([name, value]);
  }
  if (response.status === 204) return reply(204, null, headers);
  const text = await response.text();
  try {
    JSON.parse(text);
  } catch {
    // Una página de error de un proxy, por ejemplo: no se le enseña a nadie.
    return problem(response.ok ? 502 : response.status, "INVALID_RESPONSE", headers);
  }
  return reply(response.status, text, headers);
}

/** Sin este dato se entra igual: no merece la espera de una petición normal. */
const PROFILE_TIMEOUT_MS = 3_000;

/**
 * La cookie con el idioma del perfil de quien acaba de entrar, para que ya la primera página salga en él. `undefined`: no se
 * pudo leer, o la interfaz no lo tiene.
 */
async function profileLanguage(opened: Response, incoming: Headers): Promise<string | undefined> {
  const session = opened.headers
    .getSetCookie()
    .map((cookie) => /^__session=([^;]+)/.exec(cookie)?.[1])
    .find(isToken);
  if (!opened.ok || !session) return undefined;
  try {
    const response = await callApi({
      method: "GET",
      path: "/auth/me",
      credential: { session },
      language: "en",
      timeoutMs: PROFILE_TIMEOUT_MS,
      incoming,
    });
    if (!response.ok) return undefined;
    const { user } = (await response.json()) as MeResponse;
    return isLanguage(user.locale) ? languageCookie(user.locale) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Atiende `/api/…`. No es un proxy: solo existen las rutas de `API_ROUTES`, y de la petición del navegador solo pasan la
 * credencial que pide la ruta, la IP y, en las rutas que lo declaran, el cuerpo ya validado.
 */
export async function handleApi(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  // Ninguna ruta admite parámetros de búsqueda.
  const matches = (search === "" ? API_ROUTES : []).flatMap((route) => {
    const target = targetFor(route, pathname);
    return target ? [{ route, target }] : [];
  });
  if (matches.length === 0) return problem(404, "NOT_FOUND");
  const match = matches.find(({ route }) => route.method === request.method);
  if (!match) {
    return problem(405, "METHOD_NOT_ALLOWED", [
      ["Allow", matches.map((m) => m.route.method).join(", ")],
    ]);
  }
  const { route, target } = match;
  if (route.method !== "GET") {
    const rejected = checkOrigin(request.headers, env().APP_ORIGIN);
    if (rejected) return problem(403, rejected);
  }
  const credential = credentialOf(route, request.headers);
  if (!credential) {
    return route.alwaysEndsSession ? endedSession() : problem(401, "UNAUTHENTICATED");
  }
  let body: string | undefined;
  if (route.body) {
    const read = await readBody(request, route.body);
    if (!read.ok) return problem(read.status, read.code, [], read.errors);
    body = read.json;
  }
  try {
    const response = await callApi({
      method: route.method,
      path: target,
      logAs: route.target,
      credential,
      body,
      language: pickLanguage(
        cookieOf(request.headers, LANGUAGE_COOKIE),
        request.headers.get("accept-language"),
      ),
      incoming: request.headers,
    });
    if (route.alwaysEndsSession && !response.ok) return endedSession();
    const answer = await toBrowser(response);
    const language = route.opensSession && (await profileLanguage(response, request.headers));
    if (language) answer.headers.append("Set-Cookie", language);
    return answer;
  } catch (error) {
    if (route.alwaysEndsSession) return endedSession();
    const timedOut = error instanceof ApiUnavailable && error.timedOut;
    return problem(timedOut ? 504 : 502, timedOut ? "API_TIMEOUT" : "API_UNREACHABLE");
  }
}
