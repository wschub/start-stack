import type { RequestHandler } from "express";
import { bearerToken } from "../lib/http/bearer-token.ts";
import { authenticatedUser } from "../lib/http/locals.ts";
import {
  clearSessionCookie,
  type SessionCookieConfig,
  setSessionCookie,
} from "../lib/http/session-cookie.ts";
import type { AuthService } from "../services/auth.service.ts";

export interface SessionControllerDeps {
  auth: Pick<AuthService, "createSession" | "endAllSessions">;
  cookie: SessionCookieConfig;
}

export function createSessionController(deps: SessionControllerDeps) {
  /** Abre la sesión: cambia el ID token de un inicio de sesión reciente por la cookie. */
  const create: RequestHandler = async (req, res) => {
    const session = await deps.auth.createSession(bearerToken(req));
    setSessionCookie(res, deps.cookie, session);
    res.status(201).json({ expiresAt: session.expiresAt.toISOString() });
  };

  /** Cierra la sesión solo en este navegador. Una copia robada de la cookie vale hasta que caduque: ver `endAll`. */
  const end: RequestHandler = (_req, res) => {
    clearSessionCookie(res, deps.cookie);
    res.status(204).end();
  };

  /** Cierra la sesión en todos los dispositivos, también para una cookie robada. */
  const endAll: RequestHandler = async (_req, res) => {
    await deps.auth.endAllSessions(authenticatedUser(res).publicId);
    clearSessionCookie(res, deps.cookie);
    res.status(204).end();
  };

  return { create, end, endAll };
}
