import type { RequestHandler } from "express";
import { parseBody } from "../lib/http/validate.ts";
import { type RefreshCookieConfig, setRefreshCookie } from "../lib/http/refresh-cookie.ts";
import { authenticatedUser } from "../lib/http/locals.ts";
import type { RegistrationPolicy } from "../services/registration-policy.ts";
import type { AuthService } from "../services/auth.service.ts";
import type { UsersService } from "../services/users.service.ts";
import type { RolesService } from "../services/roles.service.ts";
import { toPublicUser } from "../services/public-user.ts";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
} from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  auth: AuthService;
  roles: RolesService;
  users: UsersService;
  refreshCookie: RefreshCookieConfig;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const user = await deps.auth.register(parseBody(registerSchema, req.body));
    res.status(201).json({ user });
  };

  const login: RequestHandler = async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    const user = await deps.auth.authenticate(email, password);
    const session = await deps.auth.issueSession(user);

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

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. */
  const updateMe: RequestHandler = async (req, res) => {
    const user = await deps.users.updateProfile({
      userPublicId: authenticatedUser<ReturnType<typeof toPublicUser>>(res).publicId,
      changes: parseBody(updateMeSchema, req.body),
    });
    res.json({ user });
  };

  /** Qué admite este backend, para que el frontend sepa qué pantallas mostrar. Es público. */
  const config: RequestHandler = async (_req, res) => {
    res.json({
      authProvider: "jwt",
      publicRegistration: await deps.registrationPolicy.isOpen(),
      passwordReset: true,
      passwordChange: true,
    });
  };

  /**
   * Cambia la contraseña de quien llama. Cierra todas sus sesiones y abre una nueva para este dispositivo
   * (la respuesta es la de `refresh`): el resto de dispositivos tendrá que volver a entrar.
   */
  const changePassword: RequestHandler = async (req, res) => {
    const { currentPassword, newPassword } = parseBody(changePasswordSchema, req.body);
    const user = authenticatedUser<ReturnType<typeof toPublicUser>>(res);
    const changed = await deps.auth.changePassword({
      userPublicId: user.publicId,
      currentPassword,
      newPassword,
    });
    const session = await deps.auth.issueSession(changed);

    setRefreshCookie(res, deps.refreshCookie, session.refreshToken, session.refreshTokenExpiresAt);
    res.json({
      accessToken: session.accessToken,
      tokenType: "Bearer",
      expiresIn: session.accessTokenExpiresIn,
    });
  };

  return { register, login, me, updateMe, config, changePassword };
}
