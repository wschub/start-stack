import { buildPage, type ListQuery, type Page } from "../../../../shared/pagination.ts";
import type { UserSummary, UserSummaryStore } from "../ports/user-summary-store.ts";

/** Página de resúmenes de usuario, para `GET /users/summaries`: el mismo sobre `{ data, meta }` que `ListUsers`. */
export class ListUserSummaries {
  private readonly store: UserSummaryStore;

  constructor(deps: { store: UserSummaryStore }) {
    this.store = deps.store;
  }

  async execute(query: ListQuery): Promise<Page<UserSummary>> {
    const { items, total } = await this.store.list(query);
    return buildPage(items, query, total);
  }
}
