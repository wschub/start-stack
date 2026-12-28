import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../../../entities/errors/app-error.ts";
import type { VerifiedIdentity } from "../../../use-cases/auth/ports/identity-provider.ts";
import type { UseCase } from "../../../use-cases/use-case.ts";
import type { PublicUser } from "../../../use-cases/users/public-user.ts";
import { bearerToken } from "../../../interface-adapters/http/bearer-token.ts";
import {
  readSessionCookie,
  type SessionCookieConfig,
  sessionCookieRemoval,
} from "../../../interface-adapters/http/session-cookie.ts";
import { csrfProtection } from "../csrf-protection.ts";

/** Lo necesario para admitir la cookie de sesión. Sin ello, solo vale el Bearer. */
export interface SessionAuth {
  identifySession: UseCase<string, PublicUser>;
  cookie: SessionCookieConfig;
  /** Orígenes que pueden escribir con la cookie: los mismos de CORS. */
  allowedOrigins: readonly string[];
}

/** Identifica a quien hace la petición por su access token (o su cookie de sesión) y lo deja para la ruta. */
export function requireAuth(deps: {
  identifyUser: UseCase<string, PublicUser>;
  session?: SessionAuth | undefined;
}): RequestHandler {
  const bySession = deps.session && sessionIdentifier(deps.session);
  return async (req, res, next) => {
    // Con cabecera Authorization solo cuenta el Bearer, aunque no sirva: la cookie nunca lo suple.
    const cookie =
      req.get("authorization") === undefined ? readSessionCookie(req.get("cookie")) : undefined;
    res.locals.user =
      bySession && cookie !== undefined
        ? await bySession(req, res, cookie)
        : await deps.identifyUser.execute(bearerToken(req.get("authorization")));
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
function sessionIdentifier(session: SessionAuth) {
  const csrf = csrfProtection({ allowedOrigins: session.allowedOrigins });
  return async (req: Request, res: Response, cookie: string): Promise<PublicUser> => {
    // Lanza si la petición no pasa; aquí no hay un siguiente al que llamar.
    if (!SAFE_METHODS.includes(req.method)) void csrf(req, res, () => undefined);
    try {
      return await session.identifySession.execute(cookie);
    } catch (error) {
      if (error instanceof AppError && REJECTED.includes(error.code)) {
        const { name, ...options } = sessionCookieRemoval(session.cookie);
        res.clearCookie(name, options);
      }
      throw error;
    }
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

/**
 * Solo verifica el token: se usa en el registro, donde el usuario local todavía no existe. Deja la
 * identidad verificada en `res.locals.identity`.
 */
export function verifyIdentityOnly(deps: {
  verifyIdentity: UseCase<string, VerifiedIdentity>;
}): RequestHandler {
  return async (req, res, next) => {
    res.locals.identity = await deps.verifyIdentity.execute(bearerToken(req.get("authorization")));
    next();
  };
}

export function verifiedIdentityOrUndefined(res: Response): VerifiedIdentity | undefined {
  const identity: unknown = res.locals.identity;
  return typeof identity === "object" && identity !== null && "uid" in identity
    ? (identity as VerifiedIdentity)
    : undefined;
}
