import type { RequestHandler } from "express";
import { AppError } from "../lib/errors/app-error.ts";
import type { Authenticated } from "../lib/http/locals.ts";
import type { VerifiedIdentity } from "../lib/identity/identity-provider.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

/**
 * Exige un token de acceso válido. Deja en `res.locals.user` al usuario que presenta el token.
 * Depende del servicio de autenticación, nunca de la base de datos directamente.
 */
export function requireAuth<T extends Authenticated>(deps: {
  authenticate: (token: string) => Promise<T>;
}): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError("unauthenticated");
    res.locals["user"] = await deps.authenticate(token);
    next();
  };
}

/**
 * Solo verifica el token: se usa en el registro, donde el usuario local todavía no existe. Deja la
 * identidad verificada en `res.locals.identity`.
 */
export function verifyIdentityOnly(deps: {
  verify: (token: string) => Promise<VerifiedIdentity>;
}): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError("unauthenticated");
    res.locals["identity"] = await deps.verify(token);
    next();
  };
}
