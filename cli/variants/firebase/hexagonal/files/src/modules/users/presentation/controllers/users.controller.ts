import type { RequestHandler, Response } from "express";
import { parseBody } from "../../../../shared/http/validate.ts";
import type { ChangeUserStatus } from "../../application/use-cases/change-user-status.use-case.ts";
import type { GetUser } from "../../application/use-cases/get-user.use-case.ts";
import type { CreateUserAsAdmin } from "../../../auth/application/use-cases/create-user-as-admin.use-case.ts";
import { parseListQuery } from "../../../../shared/http/list-query.ts";
import type { UpdateUserProfile } from "../../application/use-cases/update-user-profile.use-case.ts";
import type { ListUsers } from "../../application/use-cases/list-users.use-case.ts";
import {
  changeStatusSchema,
  createUserSchema,
  updateProfileSchema,
  userListSpec,
} from "../schemas/user.schemas.ts";

export interface UsersControllerDeps {
  listUsers: ListUsers;
  getUser: GetUser;
  changeUserStatus: ChangeUserStatus;
  updateUserProfile: UpdateUserProfile;
  /** Lo implementa auth (crea la cuenta en Firebase, asigna roles y claims); aquí solo se invoca. */
  createUserAsAdmin: CreateUserAsAdmin;
  /** Identificador público de quien hace la petición (lo deja el middleware de autenticación). */
  currentUserId: (res: Response) => string;
}

function idOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createUsersController(deps: UsersControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.listUsers.execute(parseListQuery(req.query, userListSpec)));
  };

  const get: RequestHandler = async (req, res) => {
    res.json({ user: await deps.getUser.execute(idOf(req.params.id)) });
  };

  const changeStatus: RequestHandler = async (req, res) => {
    const { status } = parseBody(changeStatusSchema, req.body);
    const user = await deps.changeUserStatus.execute({
      actorPublicId: deps.currentUserId(res),
      userPublicId: idOf(req.params.id),
      status,
    });
    res.json({ user });
  };

  const create: RequestHandler = async (req, res) => {
    const created = await deps.createUserAsAdmin.execute({
      ...parseBody(createUserSchema, req.body),
      actorPublicId: deps.currentUserId(res),
    });
    // `passwordResetLink` solo viene si quien da el alta es superadministrador.
    if (created.passwordResetLink !== undefined) res.set("Cache-Control", "no-store");
    res.status(201).json(created);
  };

  const update: RequestHandler = async (req, res) => {
    const user = await deps.updateUserProfile.execute({
      userPublicId: idOf(req.params.id),
      changes: parseBody(updateProfileSchema, req.body),
    });
    res.json({ user });
  };

  return { list, get, create, update, changeStatus };
}
