import type { RequestHandler, Response } from "express";
import { parseBody } from "../lib/http/validate.ts";
import type { UsersService } from "../services/users.service.ts";
import { changeStatusSchema, listUsersQuerySchema } from "../schemas/user.schemas.ts";

export interface UsersControllerDeps {
  users: UsersService;
  /** Identificador público de quien hace la petición (lo deja el middleware de autenticación). */
  currentUserId: (res: Response) => string;
}

function idOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createUsersController(deps: UsersControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.users.list(parseBody(listUsersQuerySchema, req.query)));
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

  return { list, get, changeStatus };
}
