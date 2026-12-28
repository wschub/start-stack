import type { Request } from "express";
import { AppError } from "../errors/app-error.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

/** El token de la cabecera `Authorization`; sin uno, la petición no está autenticada. */
export function bearerToken(req: Request): string {
  const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
  if (!token) throw new AppError("unauthenticated");
  return token;
}
