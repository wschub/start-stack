import type { RequestHandler } from "express";
import { parseBody } from "../lib/http/validate.ts";
import type { RegistrationPolicy } from "../services/registration-policy.ts";
import { authenticatedUser, verifiedIdentity } from "../lib/http/locals.ts";
import type { AuthService } from "../services/auth.service.ts";
import type { UsersService } from "../services/users.service.ts";
import type { RolesService } from "../services/roles.service.ts";
import { type PublicUser } from "../services/public-user.ts";
import { registerSchema, updateMeSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  auth: AuthService;
  roles: RolesService;
  users: UsersService;
  /** Si el registro está abierto hoy (ajuste `public_registration`, leído en cada petición). */
  registrationPolicy: Pick<RegistrationPolicy, "isOpen">;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const profile = parseBody(registerSchema, req.body);
    const user = await deps.auth.register({ identity: verifiedIdentity(res), profile });
    res.status(201).json({ user });
  };

  /** Perfil más lo que el front necesita para mostrar u ocultar secciones: roles y permisos. */
  const me: RequestHandler = async (_req, res) => {
    const user = authenticatedUser<PublicUser>(res);
    const access = await deps.roles.getUserAccess(user.publicId);
    res.json({
      user,
      roles: access.roles.map((role) => role.name),
      permissions: access.permissions,
    });
  };

  /** Edita el perfil de quien hace la petición. Es la única ruta que no pide un permiso: es lo suyo. No toca Firebase Auth. */
  const updateMe: RequestHandler = async (req, res) => {
    const user = await deps.users.updateProfile({
      userPublicId: authenticatedUser<PublicUser>(res).publicId,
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
