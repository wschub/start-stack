import type { NewSession } from "../../use-cases/auth/create-session.use-case.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import { bearerToken } from "../http/bearer-token.ts";
import { currentUser } from "../http/current-user.ts";
import { type Controller, created, noContent } from "../http/http.ts";
import {
  sessionCookie,
  type SessionCookieConfig,
  sessionCookieRemoval,
} from "../http/session-cookie.ts";

export interface SessionControllerDeps {
  createSession: UseCase<string, NewSession>;
  endAllSessions: UseCase<string, void>;
  cookie: SessionCookieConfig;
}

export function createSessionController(deps: SessionControllerDeps) {
  const closed = () => ({ ...noContent(), clearCookies: [sessionCookieRemoval(deps.cookie)] });

  /** Abre la sesión: cambia el ID token de un inicio de sesión reciente por la cookie. */
  const create: Controller = async (request) => {
    const session = await deps.createSession.execute(bearerToken(request.headers["authorization"]));
    return {
      ...created({ expiresAt: session.expiresAt.toISOString() }),
      cookies: [sessionCookie(deps.cookie, session)],
    };
  };

  /** Cierra la sesión solo en este navegador. Una copia robada de la cookie vale hasta que caduque: ver `endAll`. */
  const end: Controller = async () => closed();

  /** Cierra la sesión en todos los dispositivos, también para una cookie robada. */
  const endAll: Controller = async (request) => {
    await deps.endAllSessions.execute(currentUser(request).publicId);
    return closed();
  };

  return { create, end, endAll };
}
