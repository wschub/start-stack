import type { RegistrationPolicy } from "../../use-cases/auth/ports/registration-policy.ts";
import type { ChangePasswordInput } from "../../use-cases/auth/change-password.use-case.ts";
import type {
  AuthenticatedUser,
  AuthenticateUserInput,
} from "../../use-cases/auth/authenticate-user.use-case.ts";
import type { UserAccess } from "../../use-cases/auth/get-user-access.use-case.ts";
import type {
  SessionTokens,
  VerifiedPassword,
} from "../../use-cases/auth/issue-session.use-case.ts";
import type { RegisterUserInput } from "../../use-cases/auth/register-user.use-case.ts";
import type { UpdateUserProfileInput } from "../../use-cases/users/update-user-profile.use-case.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import type { PublicUser } from "../../use-cases/users/public-user.ts";
import { currentUser } from "../http/current-user.ts";
import { type Controller, created, ok } from "../http/http.ts";
import { parseBody } from "../http/parse-body.ts";
import { refreshCookie, type RefreshCookieConfig } from "../http/refresh-cookie.ts";
import { presentProfile } from "../presenters/access.presenter.ts";
import { presentSession } from "../presenters/session.presenter.ts";
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateMeSchema,
} from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  registerUser: UseCase<RegisterUserInput, PublicUser>;
  authenticateUser: UseCase<AuthenticateUserInput, AuthenticatedUser>;
  issueSession: UseCase<VerifiedPassword, SessionTokens>;
  getUserAccess: UseCase<string, UserAccess>;
  updateUserProfile: UseCase<UpdateUserProfileInput, PublicUser>;
  changePassword: UseCase<ChangePasswordInput, VerifiedPassword>;
  refreshCookie: RefreshCookieConfig;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: Controller = async (request) => {
    const user = await deps.registerUser.execute(parseBody(registerSchema, request.body));
    return created({ user });
  };

  const login: Controller = async (request) => {
    const credentials = parseBody(loginSchema, request.body);
    const { user, verified } = await deps.authenticateUser.execute(credentials);
    const session = await deps.issueSession.execute(verified);

    return {
      status: 200,
      body: { ...presentSession(session), user },
      cookies: [
        refreshCookie(deps.refreshCookie, session.refreshToken, session.refreshTokenExpiresAt),
      ],
    };
  };

  const me: Controller = async (request) => {
    const user = currentUser(request);
    return ok(presentProfile(user, await deps.getUserAccess.execute(user.publicId)));
  };

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. */
  const updateMe: Controller = async (request) => {
    const user = await deps.updateUserProfile.execute({
      userPublicId: currentUser(request).publicId,
      changes: parseBody(updateMeSchema, request.body),
    });
    return ok({ user });
  };

  /** Qué admite este backend, para que el frontend sepa qué pantallas mostrar. Es público. */
  const config: Controller = async () =>
    ok({
      authProvider: "jwt",
      publicRegistration: await deps.registrationPolicy.isOpen(),
      passwordReset: true,
      passwordChange: true,
    });

  /**
   * Cambia la contraseña de quien llama. Cierra todas sus sesiones y abre una nueva para este dispositivo
   * (la respuesta es la de `refresh`): el resto de dispositivos tendrá que volver a entrar.
   */
  const changePassword: Controller = async (request) => {
    const { currentPassword, newPassword } = parseBody(changePasswordSchema, request.body);
    const user = currentUser(request);
    const verified = await deps.changePassword.execute({
      userPublicId: user.publicId,
      currentPassword,
      newPassword,
    });
    const session = await deps.issueSession.execute(verified);

    return {
      status: 200,
      body: presentSession(session),
      cookies: [
        refreshCookie(deps.refreshCookie, session.refreshToken, session.refreshTokenExpiresAt),
      ],
    };
  };

  return { register, login, me, updateMe, config, changePassword };
}
