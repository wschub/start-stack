import type { RequestHandler } from "express";
import { parseBody } from "../../../../shared/http/validate.ts";
import { toPublicUser } from "../../../users/application/public-user.ts";
import type { CreateUserAsAdmin } from "../../application/use-cases/create-user-as-admin.use-case.ts";
import type { GetUserAccess } from "../../application/use-cases/get-user-access.use-case.ts";
import type { RegisterUser } from "../../application/use-cases/register-user.use-case.ts";
import { authenticatedUser, verifiedIdentity } from "../middlewares/require-auth.ts";
import { createUserSchema, registerSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  registerUser: RegisterUser;
  createUserAsAdmin: CreateUserAsAdmin;
  getUserAccess: GetUserAccess;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: RequestHandler = async (req, res) => {
    const profile = parseBody(registerSchema, req.body);
    const user = await deps.registerUser.execute({ identity: verifiedIdentity(res), profile });
    res.status(201).json({ user });
  };

  const createUser: RequestHandler = async (req, res) => {
    const input = parseBody(createUserSchema, req.body);
    const created = await deps.createUserAsAdmin.execute({
      ...input,
      actorPublicId: authenticatedUser(res).publicId,
    });
    res.status(201).json(created);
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

  return { register, createUser, me };
}
