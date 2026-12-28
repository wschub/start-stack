import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { RequestHandler } from "express";

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * La IP de quien llama, cuando la petición llega a través del servidor de un frontend (Next.js). Ese servidor la envía
 * en `X-Client-IP` junto con el secreto compartido en `X-Proxy-Secret`: solo entonces `req.ip` pasa a ser esa. Sin el
 * secreto, o con otro, la cabecera se ignora sin rechazar la petición: `req.ip` es la de siempre (ver TRUST_PROXY).
 *
 * Cabeceras propias, y no `X-Forwarded-For`, porque un proxy delante de la API añadiría la suya a la lista.
 */
export function forwardedClientIp(secret: string): RequestHandler {
  const expected = digest(secret);
  return (req, _res, next) => {
    const received = req.get("x-proxy-secret");
    const ip = req.get("x-client-ip");
    // Se comparan resúmenes: miden lo mismo, y el tiempo no dice cuánto se parece el secreto recibido.
    if (received && ip && isIP(ip) !== 0 && timingSafeEqual(digest(received), expected)) {
      Object.defineProperty(req, "ip", { value: ip, configurable: true });
    }
    next();
  };
}
