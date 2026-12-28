import type { CookieOptions, Request, Response } from "express";

/** Es el único nombre de cookie que Firebase Hosting deja pasar hasta un servidor. */
export const SESSION_COOKIE_NAME = "__session";

export interface SessionCookieConfig {
  /** Solo por HTTPS: siempre en producción. */
  secure: boolean;
}

function baseOptions(config: SessionCookieConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.secure,
    // Con "strict", quien llega desde un enlace de otro sitio (un correo) parecería no tener sesión. Por eso ningún
    // GET puede cambiar nada, y las escrituras con cookie pasan además por la defensa CSRF.
    sameSite: "lax",
    path: "/",
  };
}

export function setSessionCookie(
  res: Response,
  config: SessionCookieConfig,
  session: { cookie: string; expiresAt: Date },
): void {
  res.cookie(SESSION_COOKIE_NAME, session.cookie, {
    ...baseOptions(config),
    expires: session.expiresAt,
  });
}

export function clearSessionCookie(res: Response, config: SessionCookieConfig): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseOptions(config));
}

/** Lee la cookie de la cabecera. Su valor es un JWT: no lleva caracteres que haya que descodificar. */
export function readSessionCookie(req: Request): string | undefined {
  for (const pair of (req.get("cookie") ?? "").split(";")) {
    const separator = pair.indexOf("=");
    if (separator !== -1 && pair.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      return pair.slice(separator + 1).trim() || undefined;
    }
  }
  return undefined;
}
