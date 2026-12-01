import type { RequestHandler, Response } from "express";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { User } from "../../../users/domain/entities/user.entity.ts";
import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import type { AccessTokenService } from "../../application/ports/access-token-service.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

export interface RequireAuthOptions {
  /**
   * Deja pasar a quien debe cambiar su contraseña (`mustChangePassword`). Solo lo usan `GET /auth/me`
   * y `POST /auth/password/change`; el resto de rutas protegidas responde 403 `PASSWORD_CHANGE_REQUIRED`
   * (`refresh` y `logout` no pasan por aquí: se autentican con la cookie).
   */
  allowPasswordChangePending?: boolean;
}

export function requireAuth(
  deps: {
    accessTokens: AccessTokenService;
    users: UserRepository;
  },
  options: RequireAuthOptions = {},
): RequestHandler {
  return async (req, res, next) => {
    const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError("unauthenticated");

    const { subject, issuedAt } = await deps.accessTokens.verify(token);
    const user = await deps.users.findByPublicId(subject);
    if (!user) throw new AppError("unauthenticated", { code: "INVALID_TOKEN" });
    if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
    // El usuario se lee de la base en cada petición: desactivarlo, la marca de cambio obligatorio y un
    // cambio de contraseña (que invalida los tokens anteriores) se aplican al instante, no al caducar el token.
    // Se compara en segundos para que la sesión emitida en el propio cambio no se rechace a sí misma.
    if (user.passwordChangedAt && issuedAt < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
      throw new AppError("unauthenticated", { code: "PASSWORD_CHANGED" });
    }
    if (user.mustChangePassword && !options.allowPasswordChangePending) {
      throw new AppError("forbidden", { code: "PASSWORD_CHANGE_REQUIRED" });
    }

    res.locals.user = user;
    next();
  };
}

/** Devuelve el usuario que dejó `requireAuth`; falla si se usa en una ruta sin protección. */
export function authenticatedUser(res: Response): User {
  const user: unknown = res.locals.user;
  if (!(user instanceof User)) throw new AppError("unauthenticated");
  return user;
}
