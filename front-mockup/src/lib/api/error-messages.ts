import { i18n } from "@/i18n";
import { ApiError } from "./errors";

/**
 * El texto, en el idioma actual, de un código de error de la API (`EMAIL_ALREADY_EXISTS`,
 * `LAST_SUPER_ADMIN`…). Un código que la interfaz no conoce cae en el mensaje genérico: nunca se
 * enseña el código en crudo ni el texto del servidor.
 */
export function apiErrorText(code: string): string {
  const key = `apiErrors.${code}`;
  return i18n.exists(key) ? i18n.t(key as "apiErrors.UNKNOWN") : i18n.t("apiErrors.UNKNOWN");
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    // Un límite de peticiones se dice igual venga con el código que venga (un proxy puede cambiarlo).
    return apiErrorText(error.status === 429 ? "TOO_MANY_REQUESTS" : error.code);
  }
  return apiErrorText("UNKNOWN");
}
