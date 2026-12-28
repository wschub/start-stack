import "server-only";

const HOME = "/";

/** Una barra, una barra invertida o un carácter de control, codificados una o más veces (`%2f`, `%252F`…). */
const ENCODED_TRICK = /%(?:25)*(?:2f|5c|[01][0-9a-f]|7f)/i;
/** Espacios, controles y barras invertidas: los navegadores los quitan o los convierten en `/`. */
// eslint-disable-next-line no-control-regex
const RAW_TRICK = /[\u0000-\u0020\u007f\\]/;

/**
 * Adónde ir después de entrar. `value` llega en la dirección de la página, así que lo puede escribir cualquiera: solo se
 * acepta una ruta interna, que empiece por una sola barra. Todo lo demás lleva al inicio.
 */
export function safeRedirect(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) return HOME;
  if (!value.startsWith("/") || value.startsWith("//") || RAW_TRICK.test(value)) return HOME;
  const path = value.split(/[?#]/, 1)[0] ?? "";
  if (ENCODED_TRICK.test(path)) return HOME;

  // Se mira el resultado ya normalizado: `/.//evil.com` empieza por una sola barra y acaba en `//evil.com`.
  const base = "http://internal.invalid";
  if (!URL.canParse(value, base)) return HOME;
  const url = new URL(value, base);
  if (url.origin !== base || url.pathname.startsWith("//")) return HOME;
  // Volver a la página de entrada o a una ruta de datos no lleva a ningún sitio.
  if (/^\/(login|api)(\/|$)/.test(url.pathname)) return HOME;
  return `${url.pathname}${url.search}${url.hash}`;
}
