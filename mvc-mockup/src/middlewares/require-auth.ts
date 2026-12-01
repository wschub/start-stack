import type { RequestHandler } from "express";
import { AppError } from "../lib/errors/app-error.ts";
import type { Authenticated } from "../lib/http/locals.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

export interface RequireAuthOptions {
  /**
   * Deja pasar a quien debe cambiar su contraseña (`mustChangePassword`). Solo lo usan `GET /auth/me`
   * y `POST /auth/password/change`; el resto de rutas protegidas responde 403 `PASSWORD_CHANGE_REQUIRED`
   * (`refresh` y `logout` no pasan por aquí: se autentican con la cookie).
   */
  allowPasswordChangePending?: boolean;
}

/**
 * Exige un token de acceso válido. Deja en `res.locals.user` al usuario que presenta el token.
 * Depende del servicio de autenticación, nunca de la base de datos directamente.
 */
export function requireAuth<T extends Authenticated>(
  deps: {
    authenticate: (token: string) => Promise<T>;
  },
  options: RequireAuthOptions = {},
): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError("unauthenticated");
    // `authenticate` lee al usuario de la base en cada petición: la marca es la de este momento, no la del token.
    const user = await deps.authenticate(token);
    if (user.mustChangePassword && !options.allowPasswordChangePending) {
      throw new AppError("forbidden", { code: "PASSWORD_CHANGE_REQUIRED" });
    }
    res.locals["user"] = user;
    next();
  };
}
