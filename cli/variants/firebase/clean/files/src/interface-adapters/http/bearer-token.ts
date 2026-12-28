import { AppError } from "../../entities/errors/app-error.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

/** El token de la cabecera `Authorization`; sin uno, la petición no está autenticada. */
export function bearerToken(authorization: string | undefined): string {
  const token = BEARER.exec(authorization ?? "")?.[1];
  if (!token) throw new AppError("unauthenticated");
  return token;
}
