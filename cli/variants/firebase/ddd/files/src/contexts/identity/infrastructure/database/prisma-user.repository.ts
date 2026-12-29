// start-stack:imports
import { Prisma, type PrismaClient } from "../../../../generated/prisma/client.ts";
import { assertNotLastActiveSuperAdmin, lockUser } from "./super-admin-lock.ts";
import { AppError } from "../../../../shared/errors/app-error.ts";
import type { DomainEvent } from "../../../../shared/domain/domain-event.ts";
import { type EventBus, NULL_EVENT_BUS } from "../../../../shared/events/event-bus.ts";
import { DEFAULT_LOCALE, type Locale, SUPPORTED_LOCALES } from "../../../../shared/i18n/locale.ts";
import { User, type UserStatus } from "../../domain/aggregates/user.ts";
import { Email } from "../../domain/value-objects/email.ts";
import { toUserOrderBy, toUserWhere } from "./user-list-query.ts";
import type {
  UserListQuery,
  UserPage,
  UserRepository,
} from "../../domain/repositories/user.repository.ts";

interface UserRow {
  publicId: string;
  email: string;
  firebaseUid: string;
  authProvider: string;
  firstName: string;
  lastName: string;
  countryDefault: string | null;
  mobilePhone: string | null;
  locale: string;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dos únicos pueden chocar: el email o el uid de Firebase. */
function uniqueViolationCode(error: Prisma.PrismaClientKnownRequestError): string {
  const target = JSON.stringify(error.meta ?? {});
  return /firebase_?[uU]id/.test(target) ? "IDENTITY_ALREADY_REGISTERED" : "EMAIL_ALREADY_EXISTS";
}

function toLocale(value: string): Locale {
  return SUPPORTED_LOCALES.find((locale) => locale === value) ?? DEFAULT_LOCALE;
}

function toDomain(row: UserRow): User {
  return User.restore({
    publicId: row.publicId,
    email: row.email,
    firebaseUid: row.firebaseUid,
    authProvider: row.authProvider,
    firstName: row.firstName,
    lastName: row.lastName,
    countryDefault: row.countryDefault,
    mobilePhone: row.mobilePhone,
    locale: toLocale(row.locale),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export class PrismaUserRepository implements UserRepository {
  private readonly prisma: PrismaClient;
  private readonly events: EventBus;

  constructor(prisma: PrismaClient, events: EventBus = NULL_EVENT_BUS) {
    this.prisma = prisma;
    this.events = events;
  }

  async add(user: User): Promise<void> {
    let events: readonly DomainEvent[] = [];
    try {
      // La escritura y lo que se anote después (marcador de los patrones) van en la misma transacción.
      await this.prisma.$transaction(async (tx) => {
        await tx.user.create({ data: user.toProps() });
        events = user.pullEvents();
        // start-stack:events-create
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError("conflict", { code: uniqueViolationCode(error), cause: error });
      }
      throw error;
    }
    await this.events.publish(events);
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.prisma.user.findUnique({ where: { email: Email.normalize(email) } });
    return row ? toDomain(row) : null;
  }

  async findByFirebaseUid(firebaseUid: string): Promise<User | null> {
    const row = await this.prisma.user.findUnique({ where: { firebaseUid } });
    return row ? toDomain(row) : null;
  }

  async findByPublicId(publicId: string): Promise<User | null> {
    if (!UUID.test(publicId)) return null;
    const row = await this.prisma.user.findUnique({ where: { publicId } });
    return row ? toDomain(row) : null;
  }

  async list(query: UserListQuery): Promise<UserPage> {
    const where = toUserWhere(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: toUserOrderBy(query),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { roles: { select: { role: { select: { name: true } } } } },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        user: toDomain(row),
        roles: row.roles.map((item) => item.role.name).sort((a, b) => a.localeCompare(b)),
      })),
      total,
    };
  }

  async update(user: User): Promise<void> {
    const props = user.toProps();
    const data = {
      email: props.email,
      firebaseUid: props.firebaseUid,
      authProvider: props.authProvider,
      firstName: props.firstName,
      lastName: props.lastName,
      countryDefault: props.countryDefault,
      mobilePhone: props.mobilePhone,
      locale: props.locale,
      status: props.status,
      updatedAt: props.updatedAt,
    };
    let events: readonly DomainEvent[] = [];
    try {
      await this.prisma.$transaction(async (tx) => {
        if (props.status !== "ACTIVE") {
          const current = await lockUser(tx, props.publicId);
          if (current) await assertNotLastActiveSuperAdmin(tx, current);
        }
        await tx.user.update({ where: { publicId: props.publicId }, data });
        events = user.pullEvents();
        // start-stack:events-update
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new AppError("not_found", { code: "USER_NOT_FOUND", cause: error });
      }
      throw error;
    }
    await this.events.publish(events);
  }
}
