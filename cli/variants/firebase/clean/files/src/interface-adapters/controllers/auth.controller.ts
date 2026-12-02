import type { RegistrationPolicy } from "../../use-cases/auth/ports/registration-policy.ts";
import type { UserAccess } from "../../use-cases/auth/get-user-access.use-case.ts";
import type { RegisterUserInput } from "../../use-cases/auth/register-user.use-case.ts";
import type { UpdateUserProfileInput } from "../../use-cases/users/update-user-profile.use-case.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import type { PublicUser } from "../../use-cases/users/public-user.ts";
import { currentUser, verifiedIdentity } from "../http/current-user.ts";
import { type Controller, created, ok } from "../http/http.ts";
import { parseBody } from "../http/parse-body.ts";
import { presentProfile } from "../presenters/access.presenter.ts";
import { registerSchema, updateMeSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  registerUser: UseCase<RegisterUserInput, PublicUser>;
  getUserAccess: UseCase<string, UserAccess>;
  updateUserProfile: UseCase<UpdateUserProfileInput, PublicUser>;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: Controller = async (request) => {
    const profile = parseBody(registerSchema, request.body);
    const user = await deps.registerUser.execute({ identity: verifiedIdentity(request), profile });
    return created({ user });
  };

  const me: Controller = async (request) => {
    const user = currentUser(request);
    return ok(presentProfile(user, await deps.getUserAccess.execute(user.publicId)));
  };

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. No toca Firebase Auth. */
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
      authProvider: "firebase",
      publicRegistration: await deps.registrationPolicy.isOpen(),
      // La contraseña la gestiona Firebase Auth (SDK del cliente), no esta API.
      passwordReset: false,
      passwordChange: false,
    });

  return { register, me, updateMe, config };
}
