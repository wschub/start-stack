import type { RequestHandler } from "express";
import type { CreateSession } from "../../application/use-cases/create-session.use-case.ts";
import type { EndAllSessions } from "../../application/use-cases/end-all-sessions.use-case.ts";
import {
  clearSessionCookie,
  type SessionCookieConfig,
  setSessionCookie,
} from "../cookies/session-cookie.ts";
import { toAuthError } from "../middlewares/identity-errors.ts";
import { authenticatedUser, bearerToken } from "../middlewares/require-auth.ts";

export interface SessionControllerDeps {
  createSession: CreateSession;
  endAllSessions: EndAllSessions;
  cookie: SessionCookieConfig;
}

export function createSessionController(deps: SessionControllerDeps) {
  /** Abre la sesión: cambia el ID token de un inicio de sesión reciente por la cookie. */
  const create: RequestHandler = async (req, res) => {
    const idToken = bearerToken(req);
    try {
      const session = await deps.createSession.execute(idToken);
      setSessionCookie(res, deps.cookie, session);
      res.status(201).json({ expiresAt: session.expiresAt.toISOString() });
    } catch (error) {
      throw toAuthError(error);
    }
  };

  /** Cierra la sesión solo en este navegador. Una copia robada de la cookie vale hasta que caduque: ver `endAll`. */
  const end: RequestHandler = (_req, res) => {
    clearSessionCookie(res, deps.cookie);
    res.status(204).end();
  };

  /** Cierra la sesión en todos los dispositivos, también para una cookie robada. */
  const endAll: RequestHandler = async (_req, res) => {
    await deps.endAllSessions.execute(authenticatedUser(res).publicId);
    clearSessionCookie(res, deps.cookie);
    res.status(204).end();
  };

  return { create, end, endAll };
}
