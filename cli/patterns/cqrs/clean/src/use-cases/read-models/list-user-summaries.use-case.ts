import { buildPage, type ListQuery, type Page } from "../pagination/pagination.ts";
import type { UseCase } from "../use-case.ts";
import type { UserSummary, UserSummaryStore } from "./ports/user-summary-store.ts";

/** Una página del modelo de lectura de usuarios, con el mismo sobre `{ data, meta }` que `GET /users`. */
export class ListUserSummaries implements UseCase<ListQuery, Page<UserSummary>> {
  private readonly store: UserSummaryStore;

  constructor(deps: { store: UserSummaryStore }) {
    this.store = deps.store;
  }

  async execute(query: ListQuery): Promise<Page<UserSummary>> {
    const { items, total } = await this.store.list(query);
    return buildPage(items, query, total);
  }
}
