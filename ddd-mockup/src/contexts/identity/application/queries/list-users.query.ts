import { buildPage, type ListQuery, type Page } from "../../../../shared/pagination.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import { type PublicUser, toPublicUser } from "../dtos/public-user.ts";

/** Un usuario del listado: sus datos públicos y los nombres de sus roles. */
export interface UserListEntry extends PublicUser {
  roles: string[];
}

export class ListUsers {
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
