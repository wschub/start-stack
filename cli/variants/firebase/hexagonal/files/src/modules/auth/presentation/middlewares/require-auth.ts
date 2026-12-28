import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { User } from "../../../users/domain/entities/user.entity.ts";
import type { UserRepository } from "../../../users/domain/repositories/user.repository.ts";
import {
  type AccessTokenVerifier,
  IdentityProviderError,
  type SessionCookieVerifier,
  type VerifiedIdentity,
} from "../../application/ports/identity-provider.ts";
import { findActiveUser } from "../../application/active-user.ts";
import { csrfProtection } from "../../../../shared/http/csrf-protection.ts";
import {
  clearSessionCookie,
  readSessionCookie,
  type SessionCookieConfig,
} from "../cookies/session-cookie.ts";
import { toAuthError, toSessionError } from "./identity-errors.ts";

const BEARER = /^Bearer\s+(\S+)$/i;

export function bearerToken(req: Request): string {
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

/** Lo necesario para admitir la cookie de sesión. Sin ello, solo vale el Bearer. */
export interface SessionAuth {
  sessions: SessionCookieVerifier;
  cookie: SessionCookieConfig;
  /** Orígenes que pueden escribir con la cookie: los mismos de CORS. */
  allowedOrigins: readonly string[];
}

/**
 * Identifica al usuario: verifica el ID token (o la cookie de sesión, si está activada), busca su usuario local por uid y
 * rechaza a los inactivos. Los permisos no se leen del token: se consultan en la base en cada petición.
 */
export function requireAuth(deps: {
  accessTokens: AccessTokenVerifier;
  users: UserRepository;
  session?: SessionAuth | undefined;
}): RequestHandler {
  const verifySession = deps.session && sessionVerifier(deps.session);
  return async (req, res, next) => {
    // Con cabecera Authorization solo cuenta el Bearer, aunque no sirva: la cookie nunca lo suple.
    const cookie = req.get("authorization") === undefined ? readSessionCookie(req) : undefined;
    const identity =
      verifySession && cookie !== undefined
        ? await verifySession(req, res, cookie)
        : await verify(deps.accessTokens, bearerToken(req));

    res.locals.user = await findActiveUser(deps.users, identity.uid);
    next();
  };
}

/** Los métodos que no cambian nada (una prueba comprueba que ningún GET lo hace). */
const SAFE_METHODS: readonly string[] = ["GET", "HEAD", "OPTIONS"];

/**
 * Verifica la cookie. El navegador la envía solo, así que toda escritura pasa antes por la defensa CSRF. Una cookie
 * rechazada se descarta; si no se pudo comprobar (Firebase no responde), se conserva.
 */
function sessionVerifier(session: SessionAuth) {
  const csrf = csrfProtection({ allowedOrigins: session.allowedOrigins });
  return async (req: Request, res: Response, cookie: string): Promise<VerifiedIdentity> => {
    // Lanza si la petición no pasa; aquí no hay un siguiente al que llamar.
    if (!SAFE_METHODS.includes(req.method)) void csrf(req, res, () => undefined);
    try {
      return await session.sessions.verifySessionCookie(cookie);
    } catch (error) {
      if (error instanceof IdentityProviderError) clearSessionCookie(res, session.cookie);
      throw toSessionError(error);
    }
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
