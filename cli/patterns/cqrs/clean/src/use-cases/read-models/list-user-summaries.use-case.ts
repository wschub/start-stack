import type { UseCase } from "../use-case.ts";
import type { UserSummaryPage, UserSummaryStore } from "./ports/user-summary-store.ts";

export interface ListUserSummariesInput {
  page?: number | undefined;
  pageSize?: number | undefined;
  search?: string | undefined;
}

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export class ListUserSummaries implements UseCase<
  ListUserSummariesInput | undefined,
  UserSummaryPage & { page: number; pageSize: number }
> {
  private readonly store: UserSummaryStore;

  constructor(deps: { store: UserSummaryStore }) {
    this.store = deps.store;
  }

  async execute(
    input: ListUserSummariesInput = {},
  ): Promise<UserSummaryPage & { page: number; pageSize: number }> {
    const page = Math.max(1, Math.trunc(input.page ?? 1));
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)),
    );
    const search = input.search?.trim() || undefined;
    const result = await this.store.list({ page, pageSize, search });
    return { ...result, page, pageSize };
  }
}
