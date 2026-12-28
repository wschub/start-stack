import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../lib/errors/app-error.ts";
import { bearerToken } from "../lib/http/bearer-token.ts";
import { csrfProtection } from "../lib/http/csrf-protection.ts";
import type { Authenticated } from "../lib/http/locals.ts";
import {
  clearSessionCookie,
  readSessionCookie,
  type SessionCookieConfig,
} from "../lib/http/session-cookie.ts";
import type { VerifiedIdentity } from "../lib/identity/identity-provider.ts";

/** Lo necesario para admitir la cookie de sesión. Sin ello, solo vale el Bearer. */
export interface SessionAuth<T extends Authenticated> {
  authenticate: (cookie: string) => Promise<T>;
  cookie: SessionCookieConfig;
  /** Orígenes que pueden escribir con la cookie: los mismos de CORS. */
  allowedOrigins: readonly string[];
}

/**
 * Exige un token de acceso válido (o la cookie de sesión, si está activada). Deja en `res.locals.user` a quien lo
 * presenta. Depende del servicio de autenticación, nunca de la base de datos directamente.
 */
export function requireAuth<T extends Authenticated>(deps: {
  authenticate: (token: string) => Promise<T>;
  session?: SessionAuth<T> | undefined;
}): RequestHandler {
  const bySession = deps.session && sessionIdentifier(deps.session);
  return async (req, res, next) => {
    // Con cabecera Authorization solo cuenta el Bearer, aunque no sirva: la cookie nunca lo suple.
    const cookie = req.get("authorization") === undefined ? readSessionCookie(req) : undefined;
    res.locals["user"] =
      bySession && cookie !== undefined
        ? await bySession(req, res, cookie)
        : await deps.authenticate(bearerToken(req));
    next();
  };
}

/** Los métodos que no cambian nada (una prueba comprueba que ningún GET lo hace). */
const SAFE_METHODS: readonly string[] = ["GET", "HEAD", "OPTIONS"];

/** Los rechazos que significan que la cookie ya no sirve. */
const REJECTED: readonly string[] = ["SESSION_EXPIRED", "INVALID_SESSION"];

/**
 * Identifica por la cookie. El navegador la envía solo, así que toda escritura pasa antes por la defensa CSRF. Una
 * cookie rechazada se descarta; si no se pudo comprobar (Firebase no responde), se conserva.
 */
function sessionIdentifier<T extends Authenticated>(session: SessionAuth<T>) {
  const csrf = csrfProtection({ allowedOrigins: session.allowedOrigins });
  return async (req: Request, res: Response, cookie: string): Promise<T> => {
    // Lanza si la petición no pasa; aquí no hay un siguiente al que llamar.
    if (!SAFE_METHODS.includes(req.method)) void csrf(req, res, () => undefined);
    try {
      return await session.authenticate(cookie);
    } catch (error) {
      if (error instanceof AppError && REJECTED.includes(error.code)) {
        clearSessionCookie(res, session.cookie);
      }
      throw error;
    }
  };
}

/**
 * Solo verifica el token: se usa en el registro, donde el usuario local todavía no existe. Deja la
 * identidad verificada en `res.locals.identity`.
 */
export function verifyIdentityOnly(deps: {
  verify: (token: string) => Promise<VerifiedIdentity>;
}): RequestHandler {
  return async (req, res, next) => {
    res.locals["identity"] = await deps.verify(bearerToken(req));
    next();
  };
}
