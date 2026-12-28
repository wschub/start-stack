import { ApiError } from "@/lib/api/errors";
import { announceSessionChange } from "./session-sync";

/** Las dos únicas llamadas del navegador a este servidor (src/server/api-routes.ts). */
async function post(path: string, headers: Record<string, string> = {}): Promise<void> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "X-CSRF-Protection": "1", ...headers },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Could not reach the server");
  }
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { code?: unknown };
  const code = typeof body.code === "string" ? body.code : "UNKNOWN";
  throw new ApiError(response.status, response.status >= 502 ? "NETWORK_ERROR" : code, code);
}

/** Cambia el ID token por la cookie de sesión, que JavaScript no puede leer. */
export async function openSession(idToken: string): Promise<void> {
  await post("/api/auth/session", { Authorization: `Bearer ${idToken}` });
  announceSessionChange();
}

/** Carga completa, y no navegación: vacía lo que el router guardaba de quien sale. */
export async function closeSession(): Promise<void> {
  await post("/api/auth/logout");
  announceSessionChange();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- es a propósito, ver arriba
  window.location.assign("/login");
}
