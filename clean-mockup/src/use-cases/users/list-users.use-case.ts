import type { UseCase } from "../use-case.ts";
import { buildPage, type ListQuery, type Page } from "../pagination/pagination.ts";
import type { UserRepository } from "./ports/user.repository.ts";
import { type PublicUser, toPublicUser } from "./public-user.ts";

/** Un usuario del listado: sus datos públicos y los nombres de sus roles. */
export interface UserListEntry extends PublicUser {
  roles: string[];
}

export class ListUsers implements UseCase<ListQuery, Page<UserListEntry>> {
  private readonly users: UserRepository;

  constructor(deps: { users: UserRepository }) {
    this.users = deps.users;
  }

  async execute(query: ListQuery): Promise<Page<UserListEntry>> {
    const { items, total } = await this.users.list(query);
    return buildPage(
      items.map(({ user, roles }) => ({ ...toPublicUser(user), roles })),
      query,
      total,
    );
  }
}
