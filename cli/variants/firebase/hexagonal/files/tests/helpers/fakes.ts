import { AppError } from "../../src/shared/errors/app-error.ts";
import type { User } from "../../src/modules/users/domain/entities/user.entity.ts";
import type {
  UserListQuery,
  UserPage,
  UserRepository,
} from "../../src/modules/users/domain/repositories/user.repository.ts";

export class InMemoryUserRepository implements UserRepository {
  readonly byEmail = new Map<string, User>();

  async add(user: User): Promise<void> {
    if (this.byEmail.has(user.email)) {
      throw new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" });
    }
    if (await this.findByFirebaseUid(user.firebaseUid)) {
      throw new AppError("conflict", { code: "IDENTITY_ALREADY_REGISTERED" });
    }
    this.byEmail.set(user.email, user);
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.byEmail.get(email.trim().toLowerCase()) ?? null;
  }

  async findByFirebaseUid(firebaseUid: string): Promise<User | null> {
    return [...this.byEmail.values()].find((user) => user.firebaseUid === firebaseUid) ?? null;
  }

  async findByPublicId(publicId: string): Promise<User | null> {
    return [...this.byEmail.values()].find((user) => user.publicId === publicId) ?? null;
  }

  async list(query: UserListQuery): Promise<UserPage> {
    const search = query.search?.toLowerCase();
    const matches = [...this.byEmail.values()]
      .filter(
        (user) =>
          !search ||
          [user.email, user.firstName, user.lastName].some((value) =>
            value.toLowerCase().includes(search),
          ),
      )
      .sort((a, b) => a.email.localeCompare(b.email));
    const start = (query.page - 1) * query.pageSize;
    return { items: matches.slice(start, start + query.pageSize), total: matches.length };
  }

  async update(user: User): Promise<void> {
    const current = await this.findByPublicId(user.publicId);
    if (!current) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
    this.byEmail.delete(current.email);
    this.byEmail.set(user.email, user);
  }
}
