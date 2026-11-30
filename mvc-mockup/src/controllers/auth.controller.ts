import type { RequestHandler } from "express";
import { parseBody } from "../lib/http/validate.ts";
import { type RefreshCookieConfig, setRefreshCookie } from "../lib/http/refresh-cookie.ts";
import { authenticatedUser } from "../lib/http/locals.ts";
import type { AuthService } from "../services/auth.service.ts";
import type { RolesService } from "../services/roles.service.ts";
import { toPublicUser } from "../services/public-user.ts";
import { loginSchema, registerSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  auth: AuthService;
  roles: RolesService;
  refreshCookie: RefreshCookieConfig;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const user = await deps.auth.register(parseBody(registerSchema, req.body));
    res.status(201).json({ user });
  };

  const login: RequestHandler = async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    const user = await deps.auth.authenticate(email, password);
    const session = await deps.auth.issueSession(user.publicId);

    setRefreshCookie(res, deps.refreshCookie, session.refreshToken, session.refreshTokenExpiresAt);
    res.json({
      accessToken: session.accessToken,
      tokenType: "Bearer",
      expiresIn: session.accessTokenExpiresIn,
      user: toPublicUser(user),
    });
  };

  /** Perfil más lo que el front necesita para mostrar u ocultar secciones: roles y permisos. */
  const me: RequestHandler = async (_req, res) => {
    const user = authenticatedUser<ReturnType<typeof toPublicUser>>(res);
    const access = await deps.roles.getUserAccess(user.publicId);
    res.json({
      user,
      roles: access.roles.map((role) => role.name),
      permissions: access.permissions,
    });
  };

  return { register, login, me };
}
