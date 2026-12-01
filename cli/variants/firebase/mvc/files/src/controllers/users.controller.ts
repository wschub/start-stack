import type { RequestHandler, Response } from "express";
import { parseListQuery } from "../lib/http/list-query.ts";
import { parseBody } from "../lib/http/validate.ts";
import type { AuthService } from "../services/auth.service.ts";
import type { UsersService } from "../services/users.service.ts";
import {
  changeStatusSchema,
  createUserSchema,
  updateProfileSchema,
  userListSpec,
} from "../schemas/user.schemas.ts";

export interface UsersControllerDeps {
  users: UsersService;
  /** Crea la cuenta en Firebase y el usuario local (lo implementa el servicio de autenticación). */
  auth: Pick<AuthService, "createUserAsAdmin">;
  /** Identificador público de quien hace la petición (lo deja el middleware de autenticación). */
  currentUserId: (res: Response) => string;
}

function idOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createUsersController(deps: UsersControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.users.list(parseListQuery(req.query, userListSpec)));
  };

  const get: RequestHandler = async (req, res) => {
    res.json({ user: await deps.users.get(idOf(req.params.id)) });
  };

  const changeStatus: RequestHandler = async (req, res) => {
    const { status } = parseBody(changeStatusSchema, req.body);
    const user = await deps.users.changeStatus({
      actorPublicId: deps.currentUserId(res),
      userPublicId: idOf(req.params.id),
      status,
    });
    res.json({ user });
  };

  const create: RequestHandler = async (req, res) => {
    const created = await deps.auth.createUserAsAdmin({
      ...parseBody(createUserSchema, req.body),
      actorPublicId: deps.currentUserId(res),
    });
    // `passwordResetLink` solo viene si quien da el alta es superadministrador.
    if (created.passwordResetLink !== undefined) res.set("Cache-Control", "no-store");
    res.status(201).json(created);
  };

  const update: RequestHandler = async (req, res) => {
    const user = await deps.users.updateProfile({
      userPublicId: idOf(req.params.id),
      changes: parseBody(updateProfileSchema, req.body),
    });
    res.json({ user });
  };

  return { list, get, create, update, changeStatus };
}
