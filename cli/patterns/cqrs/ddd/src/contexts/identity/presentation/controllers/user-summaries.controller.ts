import type { RequestHandler } from "express";
import type { ListUserSummaries } from "../../application/queries/list-user-summaries.query.ts";
import { parseBody } from "../../../../shared/http/validate.ts";
import { listUserSummariesQuerySchema } from "../schemas/user-summaries.schemas.ts";

export interface UserSummariesControllerDeps {
  listUserSummaries: ListUserSummaries;
}

export function createUserSummariesController(deps: UserSummariesControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(
      await deps.listUserSummaries.execute(parseBody(listUserSummariesQuerySchema, req.query)),
    );
  };

  return { list };
}
