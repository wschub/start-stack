import type { Response } from "express";
import { AppError } from "../errors/app-error.ts";
import type { VerifiedIdentity } from "../identity/identity-provider.ts";

/** Lo mínimo que la capa HTTP necesita saber del usuario autenticado. */
export interface Authenticated {
  publicId: string;
}

/** Devuelve el usuario que dejó `requireAuth`; falla si se usa en una ruta sin protección. */
export function authenticatedUser<T extends Authenticated>(res: Response): T {
  const user: unknown = res.locals["user"];
  if (typeof user !== "object" || user === null || !("publicId" in user)) {
    throw new AppError("unauthenticated");
  }
  return user as T;
}

/** Devuelve la identidad que dejó `verifyIdentityOnly`. */
export function verifiedIdentity(res: Response): VerifiedIdentity {
  const identity = res.locals["identity"] as VerifiedIdentity | undefined;
  if (!identity) throw new AppError("unauthenticated");
  return identity;
}
