import type {
  CreateUserAsAdminInput,
  CreateUserAsAdminResult,
} from "../../use-cases/auth/create-user-as-admin.use-case.ts";
import type { Page } from "../../use-cases/pagination/pagination.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import type { ChangeUserStatusInput } from "../../use-cases/users/change-user-status.use-case.ts";
import type { ListQuery } from "../../use-cases/pagination/pagination.ts";
import type { UserListEntry } from "../../use-cases/users/list-users.use-case.ts";
import type { PublicUser } from "../../use-cases/users/public-user.ts";
import type { UpdateUserProfileInput } from "../../use-cases/users/update-user-profile.use-case.ts";
import { currentUser } from "../http/current-user.ts";
import { type Controller, created, ok } from "../http/http.ts";
import { parseListQuery } from "../http/list-query.ts";
import { parseBody } from "../http/parse-body.ts";
import {
  changeStatusSchema,
  createUserSchema,
  updateProfileSchema,
  userListSpec,
} from "../schemas/user.schemas.ts";

export interface UsersControllerDeps {
  listUsers: UseCase<ListQuery, Page<UserListEntry>>;
  getUser: UseCase<string, PublicUser>;
  changeUserStatus: UseCase<ChangeUserStatusInput, PublicUser>;
  updateUserProfile: UseCase<UpdateUserProfileInput, PublicUser>;
  createUserAsAdmin: UseCase<CreateUserAsAdminInput, CreateUserAsAdminResult>;
}

export function createUsersController(deps: UsersControllerDeps) {
  const list: Controller = async (request) =>
    ok(await deps.listUsers.execute(parseListQuery(request.query, userListSpec)));

  const get: Controller = async (request) =>
    ok({ user: await deps.getUser.execute(request.params.id ?? "") });

  const create: Controller = async (request) => {
    const result = await deps.createUserAsAdmin.execute({
      ...parseBody(createUserSchema, request.body),
      actorPublicId: currentUser(request).publicId,
    });
    // `passwordResetLink` solo viene si quien da el alta es superadministrador: esa respuesta no se cachea.
    const response = created(result);
    return result.passwordResetLink === undefined
      ? response
      : { ...response, headers: { "Cache-Control": "no-store" } };
  };

  const update: Controller = async (request) => {
    const user = await deps.updateUserProfile.execute({
      userPublicId: request.params.id ?? "",
      changes: parseBody(updateProfileSchema, request.body),
    });
    return ok({ user });
  };

  const changeStatus: Controller = async (request) => {
    const { status } = parseBody(changeStatusSchema, request.body);
    const user = await deps.changeUserStatus.execute({
      actorPublicId: currentUser(request).publicId,
      userPublicId: request.params.id ?? "",
      status,
    });
    return ok({ user });
  };

  return { list, get, create, update, changeStatus };
}
