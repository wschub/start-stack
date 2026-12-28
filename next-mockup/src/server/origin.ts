import "server-only";

/**
 * Defensa CSRF de todo lo que no es un GET: el `Origin` debe ser exactamente la dirección configurada, y hace falta una
 * cabecera propia. Nunca se mira `Host`, que lo escribe quien llama. Sin `Origin`, tampoco: un navegador siempre lo envía.
 */
export function checkOrigin(headers: Headers, appOrigin: string): string | undefined {
  if (headers.get("origin") !== appOrigin) return "ORIGIN_NOT_ALLOWED";
  if (!headers.get("x-csrf-protection")) return "CSRF_HEADER_MISSING";
  return undefined;
}
