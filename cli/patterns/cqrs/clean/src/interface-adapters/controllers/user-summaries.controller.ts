import type { UseCase } from "../../use-cases/use-case.ts";
import type { UserSummaryPage } from "../../use-cases/read-models/ports/user-summary-store.ts";
import type { ListUserSummariesInput } from "../../use-cases/read-models/list-user-summaries.use-case.ts";
import { type Controller, ok } from "../http/http.ts";
import { parseBody } from "../http/parse-body.ts";
import { listUserSummariesQuerySchema } from "../schemas/user-summaries.schemas.ts";

export interface UserSummariesControllerDeps {
  listUserSummaries: UseCase<
    ListUserSummariesInput | undefined,
    UserSummaryPage & { page: number; pageSize: number }
  >;
}

export function createUserSummariesController(deps: UserSummariesControllerDeps) {
  const list: Controller = async (request) =>
    ok(
      await deps.listUserSummaries.execute(parseBody(listUserSummariesQuerySchema, request.query)),
    );

  return { list };
}
