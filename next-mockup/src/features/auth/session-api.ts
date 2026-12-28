import { mutate } from "@/lib/api/mutate";
import { announceSessionChange } from "./session-sync";

/** Cambia el ID token por la cookie de sesión, que JavaScript no puede leer. */
export async function openSession(idToken: string): Promise<void> {
  await mutate("POST", "/api/auth/session", { idToken });
  announceSessionChange();
}

/** Carga completa, y no navegación: vacía lo que el router guardaba de quien sale. */
export async function closeSession(): Promise<void> {
  await mutate("POST", "/api/auth/logout");
  announceSessionChange();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- es a propósito, ver arriba
  window.location.assign("/login");
}
