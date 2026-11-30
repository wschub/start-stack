import type { RequestHandler } from "express";
import { AppError } from "../lib/errors/app-error.ts";
import {
  clearRefreshCookie,
  readRefreshCookie,
  type RefreshCookieConfig,
  setRefreshCookie,
} from "../lib/http/refresh-cookie.ts";
import type { AuthService } from "../services/auth.service.ts";

export interface SessionControllerDeps {
  auth: AuthService;
  refreshCookie: RefreshCookieConfig;
}

export function createSessionController(deps: SessionControllerDeps) {
  const refresh: RequestHandler = async (req, res) => {
    const token = readRefreshCookie(req);
    if (!token) throw new AppError("unauthenticated", { code: "INVALID_REFRESH_TOKEN" });

    try {
      const session = await deps.auth.refreshSession(token);
      setRefreshCookie(
        res,
        deps.refreshCookie,
        session.refreshToken,
        session.refreshTokenExpiresAt,
      );
      res.json({
        accessToken: session.accessToken,
        tokenType: "Bearer",
        expiresIn: session.accessTokenExpiresIn,
      });
    } catch (error) {
      // Una sesión rechazada ya no sirve: se pide al navegador que descarte la cookie.
      if (
        error instanceof AppError &&
        (error.kind === "unauthenticated" || error.kind === "forbidden")
      ) {
        clearRefreshCookie(res, deps.refreshCookie);
      }
      throw error;
    }
  };

  const logout: RequestHandler = async (req, res) => {
    const token = readRefreshCookie(req);
    if (token) await deps.auth.revokeSession(token);
    clearRefreshCookie(res, deps.refreshCookie);
    res.status(204).end();
  };

  return { refresh, logout };
}
