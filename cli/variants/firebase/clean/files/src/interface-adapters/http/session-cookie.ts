import type { HttpCookie, HttpCookieOptions, HttpCookieRemoval } from "./http.ts";

/** Es el único nombre de cookie que Firebase Hosting deja pasar hasta un servidor. */
export const SESSION_COOKIE_NAME = "__session";

export interface SessionCookieConfig {
  /** Solo por HTTPS: siempre en producción. */
  secure: boolean;
}

function baseOptions(config: SessionCookieConfig): HttpCookieOptions {
  return {
    httpOnly: true,
    secure: config.secure,
    // Con "strict", quien llega desde un enlace de otro sitio (un correo) parecería no tener sesión. Por eso ningún
    // GET puede cambiar nada, y las escrituras con cookie pasan además por la defensa CSRF.
    sameSite: "lax",
    path: "/",
  };
}

export function sessionCookie(
  config: SessionCookieConfig,
  session: { cookie: string; expiresAt: Date },
): HttpCookie {
  return {
    ...baseOptions(config),
    name: SESSION_COOKIE_NAME,
    value: session.cookie,
    expires: session.expiresAt,
  };
}

export function sessionCookieRemoval(config: SessionCookieConfig): HttpCookieRemoval {
  return { ...baseOptions(config), name: SESSION_COOKIE_NAME };
}

/** Lee la cookie de la cabecera `Cookie`. Su valor es un JWT: no lleva caracteres que haya que descodificar. */
export function readSessionCookie(header: string | undefined): string | undefined {
  for (const pair of (header ?? "").split(";")) {
    const separator = pair.indexOf("=");
    if (separator !== -1 && pair.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      return pair.slice(separator + 1).trim() || undefined;
    }
  }
  return undefined;
}
