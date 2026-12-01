import type { Page } from "../../use-cases/pagination/pagination.ts";
import type { ListQuery } from "../../use-cases/pagination/pagination.ts";
import type { UserSummary } from "../../use-cases/read-models/ports/user-summary-store.ts";
import type { UseCase } from "../../use-cases/use-case.ts";
import { type Controller, ok } from "../http/http.ts";
import { parseListQuery } from "../http/list-query.ts";
import { userSummaryListSpec } from "../schemas/user-summaries.schemas.ts";

export interface UserSummariesControllerDeps {
  listUserSummaries: UseCase<ListQuery, Page<UserSummary>>;
}

export function createUserSummariesController(deps: UserSummariesControllerDeps) {
  const list: Controller = async (request) =>
    ok(await deps.listUserSummaries.execute(parseListQuery(request.query, userSummaryListSpec)));

  return { list };
}
