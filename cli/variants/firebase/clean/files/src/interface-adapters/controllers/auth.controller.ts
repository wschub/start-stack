import type {
  CreateUserAsAdminInput,
  CreateUserAsAdminResult,
} from "../../use-cases/auth/create-user-as-admin.use-case.ts";
import type { UserAccess } from "../../use-cases/auth/get-user-access.use-case.ts";
import type { RegisterUserInput } from "../../use-cases/auth/register-user.use-case.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import type { PublicUser } from "../../use-cases/users/public-user.ts";
import { currentUser, verifiedIdentity } from "../http/current-user.ts";
import { type Controller, created, ok } from "../http/http.ts";
import { parseBody } from "../http/parse-body.ts";
import { presentProfile } from "../presenters/access.presenter.ts";
import { createUserSchema, registerSchema } from "../schemas/auth.schemas.ts";

export interface AuthControllerDeps {
  registerUser: UseCase<RegisterUserInput, PublicUser>;
  createUserAsAdmin: UseCase<CreateUserAsAdminInput, CreateUserAsAdminResult>;
  getUserAccess: UseCase<string, UserAccess>;
}

export function createAuthController(deps: AuthControllerDeps) {
  const register: Controller = async (request) => {
    const profile = parseBody(registerSchema, request.body);
    const user = await deps.registerUser.execute({ identity: verifiedIdentity(request), profile });
    return created({ user });
  };

  const createUser: Controller = async (request) => {
    const input = parseBody(createUserSchema, request.body);
    const result = await deps.createUserAsAdmin.execute({
      ...input,
      actorPublicId: currentUser(request).publicId,
    });
    return created(result);
  };

  const me: Controller = async (request) => {
    const user = currentUser(request);
    return ok(presentProfile(user, await deps.getUserAccess.execute(user.publicId)));
  };

  return { register, createUser, me };
}
