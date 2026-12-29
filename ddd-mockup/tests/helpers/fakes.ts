import { AppError } from "../../src/shared/errors/app-error.ts";
import { type EventBus, NULL_EVENT_BUS } from "../../src/shared/events/event-bus.ts";
import type { PasswordHasher } from "../../src/contexts/identity/application/ports/password-hasher.ts";
import type { User } from "../../src/contexts/identity/domain/aggregates/user.ts";
import type {
  UserListQuery,
  UserPage,
  UserRepository,
} from "../../src/contexts/identity/domain/repositories/user.repository.ts";

export class InMemoryUserRepository implements UserRepository {
  readonly byEmail = new Map<string, User>();
  private readonly events: EventBus;

  /** Como el repositorio real, publica los eventos de los agregados que guarda. */
  constructor(events: EventBus = NULL_EVENT_BUS) {
    this.events = events;
  }

  async add(user: User): Promise<void> {
    if (this.byEmail.has(user.email)) {
      throw new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" });
    }
    this.byEmail.set(user.email, user);
    await this.events.publish(user.pullEvents());
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.byEmail.get(email.trim().toLowerCase()) ?? null;
  }

  async findByPublicId(publicId: string): Promise<User | null> {
    return [...this.byEmail.values()].find((user) => user.publicId === publicId) ?? null;
  }

  /** Nombres de los roles de un usuario; `InMemoryRoleRepository` lo conecta a sus asignaciones. */
  roleNamesOf: (userPublicId: string) => string[] = () => [];

  async list(query: UserListQuery): Promise<UserPage> {
    const needle = query.q?.toLowerCase();
    const status = query.filters.status;
    const role =
      typeof query.filters.role === "string" ? query.filters.role.toLowerCase() : undefined;
    const created = query.filters.createdAt;
    const range = typeof created === "object" ? created : undefined;
    const compare = (a: User, b: User): number => {
      for (const { field, direction } of query.sort) {
        const key = field as
          "email" | "firstName" | "lastName" | "status" | "createdAt" | "updatedAt";
        const left = a[key];
        const right = b[key];
        const order =
          left instanceof Date && right instanceof Date
            ? left.getTime() - right.getTime()
            : String(left).localeCompare(String(right));
        if (order !== 0) return direction === "asc" ? order : -order;
      }
      return a.publicId.localeCompare(b.publicId);
    };
    const matches = [...this.byEmail.values()]
      .filter(
        (user) =>
          (!needle ||
            [user.email, user.firstName, user.lastName].some((value) =>
              value.toLowerCase().includes(needle),
            )) &&
          (status === undefined || user.status === status) &&
          (role === undefined ||
            this.roleNamesOf(user.publicId).some((name) => name.toLowerCase() === role)) &&
          (!range?.from || user.createdAt >= range.from) &&
          (!range?.to || user.createdAt <= range.to),
      )
      .sort(compare);
    const start = (query.page - 1) * query.pageSize;
    return {
      items: matches.slice(start, start + query.pageSize).map((user) => ({
        user,
        roles: this.roleNamesOf(user.publicId),
      })),
      total: matches.length,
    };
  }

  async update(user: User, expectedPasswordHash?: string): Promise<void> {
    const current = await this.findByPublicId(user.publicId);
    if (!current) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
    if (expectedPasswordHash !== undefined && current.passwordHash !== expectedPasswordHash) {
      throw new AppError("unauthenticated", { code: "PASSWORD_CHANGED" });
    }
    this.byEmail.delete(current.email);
    this.byEmail.set(user.email, user);
    await this.events.publish(user.pullEvents());
  }
}

export class FakePasswordHasher implements PasswordHasher {
  hashCalls = 0;
  verifyCalls = 0;

  async hash(plain: string): Promise<string> {
    this.hashCalls += 1;
    return `hashed:${plain}`;
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    this.verifyCalls += 1;
    return hash === `hashed:${plain}`;
  }
}
