import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { MeResponse } from "@/lib/api/types";
import { ApiUnavailable, callApi, isToken } from "./api";
import { requestLanguage } from "./language";

export const SESSION_COOKIE = "__session";

/** Por qué no vale una cookie que sí estaba. */
export type Rejection = "expired" | "inactive" | "notRegistered";

export type Session =
  { status: "open"; me: MeResponse } | { status: "none" } | { status: "rejected"; why: Rejection };

/** Pide algo a la API con la sesión de quien hace esta petición. Solo para lo que pinta el servidor. */
export async function apiGet(
  path: `/${string}`,
  query?: Record<string, string> | URLSearchParams,
): Promise<Response> {
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  return callApi({
    method: "GET",
    path,
    query,
    credential: isToken(session) ? { session } : undefined,
    language: await requestLanguage(),
    incoming: await headers(),
  });
}

async function codeOf(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => undefined)) as { code?: unknown } | undefined;
  return typeof body?.code === "string" ? body.code : undefined;
}

/**
 * Quién hace esta petición, según la API. `cache()` lo recuerda solo mientras se pinta esta página: cada pregunta le cuesta a
 * la API una consulta a Firebase. Si la API no contesta, falla: no saberlo no es haber cerrado la sesión.
 */
export const readSession = cache(async (): Promise<Session> => {
  if (!isToken((await cookies()).get(SESSION_COOKIE)?.value)) return { status: "none" };
  const response = await apiGet("/auth/me");
  if (response.ok) return { status: "open", me: (await response.json()) as MeResponse };
  if (response.status === 401 || response.status === 403) {
    const code = await codeOf(response);
    if (code === "ACCOUNT_INACTIVE") return { status: "rejected", why: "inactive" };
    if (code === "USER_NOT_REGISTERED") return { status: "rejected", why: "notRegistered" };
    return { status: "rejected", why: "expired" };
  }
  throw new ApiUnavailable(false);
});

/**
 * Para las páginas de quien aún no ha entrado. La cookie puede haber caducado: solo la API lo sabe. Si no contesta, se puede
 * entrar igualmente.
 */
export const readSessionIfPossible = (): Promise<Session> =>
  readSession().catch(() => ({ status: "none" }));

/**
 * Exige sesión, o lleva a la página de entrada. Va en CADA página protegida, no en el layout: Next.js no vuelve a ejecutar
 * los layouts al navegar entre páginas.
 */
export async function requireSession(from: `/${string}`): Promise<MeResponse> {
  const session = await readSession();
  if (session.status === "open") return session.me;
  redirectToLogin(from);
}

export function redirectToLogin(from: `/${string}`): never {
  // El motivo no va en la dirección (cualquiera podría escribirlo): la página de entrada vuelve a mirar la sesión.
  redirect(from === "/" ? "/login" : `/login?${new URLSearchParams({ from })}`);
}
