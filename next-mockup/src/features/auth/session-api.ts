import { mutate } from "@/lib/api/mutate";
import { announceSessionChange } from "./session-sync";

/** Cambia el ID token por la cookie de sesión, que JavaScript no puede leer. */
export async function openSession(idToken: string): Promise<void> {
  await mutate("POST", "/api/auth/session", { idToken });
  announceSessionChange();
}

/** En este navegador, o en todos los dispositivos: eso también anula una cookie robada. */
export async function closeSession(everywhere = false): Promise<void> {
  await mutate("POST", everywhere ? "/api/auth/logout-all" : "/api/auth/logout");
  announceSessionChange();
  // Carga completa, y no navegación: vacía lo que el router guardaba de quien sale.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- es a propósito, ver arriba
  window.location.assign("/login");
}
