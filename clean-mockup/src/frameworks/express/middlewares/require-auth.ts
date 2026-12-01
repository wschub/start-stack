import type { RequestHandler, Response } from "express";
import { AppError } from "../../../entities/errors/app-error.ts";
import type { UseCase } from "../../../use-cases/use-case.ts";
import type { PublicUser } from "../../../use-cases/users/public-user.ts";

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
 * Identifica a quien hace la petición por su access token y lo deja disponible para la ruta. El usuario se
 * lee de la base en cada petición, así que la marca `mustChangePassword` es la de ese momento, no la del token.
 */
export function requireAuth(
  deps: { identifyUser: UseCase<string, PublicUser> },
  options: RequireAuthOptions = {},
): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError("unauthenticated");

    const user = await deps.identifyUser.execute(token);
    if (user.mustChangePassword && !options.allowPasswordChangePending) {
      throw new AppError("forbidden", { code: "PASSWORD_CHANGE_REQUIRED" });
    }
    res.locals.user = user;
    next();
  };
}

function isPublicUser(value: unknown): value is PublicUser {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { publicId?: unknown }).publicId === "string"
  );
}

export function authenticatedUserOrUndefined(res: Response): PublicUser | undefined {
  const user: unknown = res.locals.user;
  return isPublicUser(user) ? user : undefined;
}

/** Devuelve el usuario que dejó `requireAuth`; falla si se usa en una ruta sin protección. */
export function authenticatedUser(res: Response): PublicUser {
  const user = authenticatedUserOrUndefined(res);
  if (!user) throw new AppError("unauthenticated");
  return user;
}
