import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { User } from "../../../users/domain/entities/user.entity.ts";
import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import type {
  AccessTokenVerifier,
  VerifiedIdentity,
} from "../../application/ports/identity-provider.ts";
import { toAuthError } from "./identity-errors.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

function bearerToken(req: Request): string {
  const token = BEARER.exec(req.get("authorization") ?? "")?.[1];
  if (!token) throw new AppError("unauthenticated");
  return token;
}

async function verify(verifier: AccessTokenVerifier, token: string): Promise<VerifiedIdentity> {
  try {
    return await verifier.verifyIdToken(token);
  } catch (error) {
    throw toAuthError(error);
  }
}

/**
 * Identifica al usuario: verifica el ID token con el proveedor, busca su usuario local por uid y
 * rechaza a los inactivos. Los permisos no se leen del token: se consultan en la base en cada petición.
 */
export function requireAuth(deps: {
  accessTokens: AccessTokenVerifier;
  users: UserRepository;
}): RequestHandler {
  return async (req, res, next) => {
    const identity = await verify(deps.accessTokens, bearerToken(req));
    const user = await deps.users.findByFirebaseUid(identity.uid);
    if (!user) throw new AppError("unauthenticated", { code: "USER_NOT_REGISTERED" });
    if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });

    res.locals.user = user;
    next();
  };
}

/**
 * Solo verifica el token: se usa en el registro, donde el usuario local todavía no existe.
 * Deja la identidad verificada para `verifiedIdentity`.
 */
export function verifyIdentityOnly(deps: { accessTokens: AccessTokenVerifier }): RequestHandler {
  return async (req, res, next) => {
    res.locals.identity = await verify(deps.accessTokens, bearerToken(req));
    next();
  };
}

/** Devuelve el usuario que dejó `requireAuth`; falla si se usa en una ruta sin protección. */
export function authenticatedUser(res: Response): User {
  const user: unknown = res.locals.user;
  if (!(user instanceof User)) throw new AppError("unauthenticated");
  return user;
}

/** Devuelve la identidad que dejó `verifyIdentityOnly`. */
export function verifiedIdentity(res: Response): VerifiedIdentity {
  const identity = res.locals.identity as VerifiedIdentity | undefined;
  if (!identity) throw new AppError("unauthenticated");
  return identity;
}
