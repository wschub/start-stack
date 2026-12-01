import type { RequestHandler } from "express";
import type { ListUserSummaries } from "../../application/queries/list-user-summaries.query.ts";
import { parseListQuery } from "../../../../shared/http/list-query.ts";
import { userSummaryListSpec } from "../schemas/user-summaries.schemas.ts";

export interface UserSummariesControllerDeps {
  listUserSummaries: ListUserSummaries;
}

export function createUserSummariesController(deps: UserSummariesControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.listUserSummaries.execute(parseListQuery(req.query, userSummaryListSpec)));
  };

  return { list };
}
