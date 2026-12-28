import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { RequestHandler } from "express";

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * La IP de quien llama, cuando la petición llega a través del servidor de un frontend (Next.js). Ese servidor la envía
 * en `X-Client-IP` junto con el secreto compartido en `X-Proxy-Secret`: solo entonces `req.ip` pasa a ser esa. Sin el
 * secreto, o con otro, la cabecera se ignora sin rechazar la petición: `req.ip` es la de siempre (ver TRUST_PROXY).
 *
 * El secreto se borra de la petición en cuanto se lee, aunque la API no tenga uno: nada de lo que viene después (el log,
 * un error que lleve las cabeceras) puede mostrarlo.
 *
 * Cabeceras propias, y no `X-Forwarded-For`, porque un proxy delante de la API añadiría la suya a la lista.
 */
export function forwardedClientIp(secret: string | undefined): RequestHandler {
  const expected = secret ? digest(secret) : undefined;
  return (req, _res, next) => {
    const received = req.get("x-proxy-secret");
    const ip = req.get("x-client-ip");
    delete req.headers["x-proxy-secret"];
    if (!expected || !received || !ip || isIP(ip) === 0) return next();
    // Se comparan resúmenes: miden lo mismo, y el tiempo no dice cuánto se parece el secreto recibido.
    if (timingSafeEqual(digest(received), expected)) {
      Object.defineProperty(req, "ip", { value: ip, configurable: true });
    }
    next();
  };
}
