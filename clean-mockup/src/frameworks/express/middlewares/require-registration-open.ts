import type { RequestHandler } from "express";
import { AppError } from "../../../entities/errors/app-error.ts";
import type { RegistrationPolicy } from "../../../use-cases/auth/ports/registration-policy.ts";

/**
 * `POST /auth/register` existe siempre, pero solo responde si el ajuste `public_registration` está activo (se
 * lee en cada petición, con la caché corta del servicio de ajustes). Va ANTES del limitador: un 404 no gasta cupo.
 */
export function requireRegistrationOpen(
  policy: Pick<RegistrationPolicy, "isOpen">,
): RequestHandler {
  return async (_req, _res, next) => {
    if (!(await policy.isOpen())) {
      throw new AppError("not_found", { code: "REGISTRATION_DISABLED" });
    }
    next();
  };
}
