import "server-only";
import { randomUUID } from "node:crypto";
import { type Language } from "@/i18n";
import { clientIp } from "./client-ip";
import { env } from "./env";
import { logApiFailure } from "./log";

const TIMEOUT_MS = 10_000;
/** Un JWT: sin nada que pueda romper una cabecera. */
const TOKEN = /^[A-Za-z0-9._-]{1,4096}$/;

export const isToken = (value: string | undefined): value is string =>
  value !== undefined && TOKEN.test(value);

export type Credential = { session: string } | { bearer: string } | undefined;

export interface ApiCall {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Ruta de la API: una constante del código, con el identificador ya comprobado si lleva uno (`targetFor`). */
  path: `/${string}`;
  /** Lo que se registra en vez de `path`. */
  logAs?: string;
  /** Nunca se registra: puede llevar el correo que alguien busca. */
  query?: Record<string, string> | URLSearchParams;
  credential: Credential;
  /** JSON ya validado (`readBody`). */
  body?: string | undefined;
  language: Language;
  /** Cuánto se espera, si no es lo normal. */
  timeoutMs?: number;
  /** Las cabeceras de quien nos llama. Solo se mira de ellas la IP; ninguna se reenvía. */
  incoming: Headers;
}

/** La API no contestó, o contestó algo que no se puede usar. No guarda el error original: podría llevar la petición. */
export class ApiUnavailable extends Error {
  readonly timedOut: boolean;

  constructor(timedOut: boolean) {
    super("The API is not available");
    this.name = "ApiUnavailable";
    this.timedOut = timedOut;
  }
}

function headersFor(call: ApiCall, requestId: string): Headers {
  const { APP_ORIGIN, CLIENT_IP_HOPS, PROXY_SECRET } = env();
  const headers = new Headers({
    Accept: "application/json",
    "Accept-Language": call.language,
    "X-Request-Id": requestId,
  });
  if (call.method !== "GET") {
    headers.set("Origin", APP_ORIGIN);
    headers.set("X-CSRF-Protection", "1");
  }
  if (call.body !== undefined) headers.set("Content-Type", "application/json");
  if (call.credential) {
    if ("session" in call.credential) headers.set("Cookie", `__session=${call.credential.session}`);
    else headers.set("Authorization", `Bearer ${call.credential.bearer}`);
  }
  const ip = clientIp(call.incoming, CLIENT_IP_HOPS);
  if (ip !== undefined && PROXY_SECRET !== undefined) {
    headers.set("X-Client-IP", ip);
    headers.set("X-Proxy-Secret", PROXY_SECRET);
  }
  return headers;
}

const systemCode = (error: unknown): string | undefined => {
  const cause =
    error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" && /^[A-Z_]{1,40}$/.test(cause.code)
    ? cause.code
    : undefined;
};

/** El único sitio que llama a la API: dirección fija, cabeceras hechas desde cero, sin caché y sin seguir redirecciones. */
export async function callApi(call: ApiCall): Promise<Response> {
  const requestId = randomUUID();
  const query = call.query ? `?${new URLSearchParams(call.query)}` : "";
  const about = { method: call.method, path: call.logAs ?? call.path, requestId };

  let response: Response;
  try {
    response = await fetch(`${env().API_URL}${call.path}${query}`, {
      method: call.method,
      headers: headersFor(call, requestId),
      body: call.body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(call.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    logApiFailure({ ...about, reason: timedOut ? "timeout" : "network", code: systemCode(error) });
    throw new ApiUnavailable(timedOut);
  }
  if (response.status >= 300 && response.status < 400) {
    logApiFailure({ ...about, reason: "redirect", status: response.status });
    throw new ApiUnavailable(false);
  }
  if (response.status >= 500) {
    logApiFailure({ ...about, reason: "server_error", status: response.status });
  }
  return response;
}
