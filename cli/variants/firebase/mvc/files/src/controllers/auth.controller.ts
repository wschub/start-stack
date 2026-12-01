import type { RequestHandler } from "express";
import { parseBody } from "../lib/http/validate.ts";
import { authenticatedUser, verifiedIdentity } from "../lib/http/locals.ts";
import type { AuthService } from "../services/auth.service.ts";
import type { RolesService } from "../services/roles.service.ts";
import { type PublicUser } from "../services/public-user.ts";
import { createUserSchema, registerSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  auth: AuthService;
  roles: RolesService;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const profile = parseBody(registerSchema, req.body);
    const user = await deps.auth.register({ identity: verifiedIdentity(res), profile });
    res.status(201).json({ user });
  };

  const createUser: RequestHandler = async (req, res) => {
    const input = parseBody(createUserSchema, req.body);
    const created = await deps.auth.createUserAsAdmin({
      ...input,
      actorPublicId: authenticatedUser(res).publicId,
    });
    res.status(201).json(created);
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

  return { register, createUser, me };
}
