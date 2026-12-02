import type { RequestHandler } from "express";
import { parseBody } from "../../../../shared/http/validate.ts";
import type { UpdateUserProfile } from "../../../users/application/use-cases/update-user-profile.use-case.ts";
import { toPublicUser } from "../../../users/application/public-user.ts";
import type { GetUserAccess } from "../../application/use-cases/get-user-access.use-case.ts";
import type { RegisterUser } from "../../application/use-cases/register-user.use-case.ts";
import { authenticatedUser, verifiedIdentity } from "../middlewares/require-auth.ts";
import { registerSchema, updateMeSchema } from "../schemas/auth.schemas.ts";
import type { RegistrationPolicy } from "../../application/registration-policy.ts";

export interface AuthControllerDeps {
  registerUser: RegisterUser;
  getUserAccess: GetUserAccess;
  updateUserProfile: UpdateUserProfile;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const profile = parseBody(registerSchema, req.body);
    const user = await deps.registerUser.execute({ identity: verifiedIdentity(res), profile });
    res.status(201).json({ user });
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

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. No toca Firebase Auth. */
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
      authProvider: "firebase",
      publicRegistration: await deps.registrationPolicy.isOpen(),
      // La contraseña la gestiona Firebase Auth (SDK del cliente), no esta API.
      passwordReset: false,
      passwordChange: false,
    });
  };

  return { register, me, updateMe, config };
}
