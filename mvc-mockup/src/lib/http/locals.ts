import type { Response } from "express";
import { AppError } from "../errors/app-error.ts";

/** Lo mínimo que la capa HTTP necesita saber del usuario autenticado. */
export interface Authenticated {
  publicId: string;
  /** La contraseña actual la fijó otra persona: debe cambiarla antes de usar el resto de la API. */
  mustChangePassword?: boolean;
}

/** Devuelve el usuario que dejó `requireAuth`; falla si se usa en una ruta sin protección. */
export function authenticatedUser<T extends Authenticated>(res: Response): T {
  const user: unknown = res.locals["user"];
  if (typeof user !== "object" || user === null || !("publicId" in user)) {
    throw new AppError("unauthenticated");
  }
  return user as T;
}
