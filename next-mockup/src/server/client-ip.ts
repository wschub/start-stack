import "server-only";
import { isIP } from "node:net";

/**
 * La IP de la persona, según cuántos proxies de confianza (`hops`) hay delante de esta web. Cada proxy añade al final de
 * `X-Forwarded-For` la dirección de quien le habló, así que la buena es la número `hops` contando desde la derecha: lo que
 * quede a su izquierda lo pudo escribir cualquiera.
 *
 * Con 0 no hay ninguna: Next.js no expone la IP del socket de forma fiable (rellena la cabecera con ella solo si el cliente
 * no la envió). Sin una IP válida en esa posición, tampoco.
 */
export function clientIp(headers: Headers, hops: number): string | undefined {
  if (hops < 1) return undefined;
  const addresses = (headers.get("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim());
  const candidate = addresses.at(-hops);
  return candidate !== undefined && isIP(candidate) !== 0 ? candidate : undefined;
}
