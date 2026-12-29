import type { RequestHandler } from "express";
import { parseBody } from "../../../../shared/http/validate.ts";
import type { UpdateUserProfile } from "../../application/commands/update-user-profile.command.ts";
import { toPublicUser } from "../../application/dtos/public-user.ts";
import type { GetUserAccess } from "../../application/queries/get-user-access.query.ts";
import type { AuthenticateUser } from "../../application/commands/authenticate-user.command.ts";
import type { IssueSession } from "../../application/commands/issue-session.command.ts";
import type { RegisterUser } from "../../application/commands/register-user.command.ts";
import { type RefreshCookieConfig, setRefreshCookie } from "../cookies/refresh-cookie.ts";
import { authenticatedUser } from "../middlewares/require-auth.ts";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
} from "../schemas/auth.schemas.ts";
import type { RegistrationPolicy } from "../../application/ports/registration-policy.ts";
import type { ChangePassword } from "../../application/commands/change-password.command.ts";

export interface AuthControllerDeps {
  registerUser: RegisterUser;
  authenticateUser: AuthenticateUser;
  issueSession: IssueSession;
  getUserAccess: GetUserAccess;
  refreshCookie: RefreshCookieConfig;
  updateUserProfile: UpdateUserProfile;
  changePassword: ChangePassword;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const user = await deps.registerUser.execute(parseBody(registerSchema, req.body));
    res.status(201).json({ user });
  };

  const login: RequestHandler = async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    const user = await deps.authenticateUser.execute({ email, password });
    const session = await deps.issueSession.execute(user);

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
    const user = authenticatedUser(res);
    const access = await deps.getUserAccess.execute(user.publicId);
    res.json({
      user: toPublicUser(user),
      roles: access.roles.map((role) => role.name),
      permissions: access.permissions,
    });
  };

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. */
  const updateMe: RequestHandler = async (req, res) => {
    const user = await deps.updateUserProfile.execute({
      userPublicId: authenticatedUser(res).publicId,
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
    const user = authenticatedUser(res);
    const changed = await deps.changePassword.execute({
      userPublicId: user.publicId,
      currentPassword,
      newPassword,
    });
    const session = await deps.issueSession.execute(changed);

    setRefreshCookie(res, deps.refreshCookie, session.refreshToken, session.refreshTokenExpiresAt);
    res.json({
      accessToken: session.accessToken,
      tokenType: "Bearer",
      expiresIn: session.accessTokenExpiresIn,
    });
  };

  return { register, login, me, updateMe, config, changePassword };
}
