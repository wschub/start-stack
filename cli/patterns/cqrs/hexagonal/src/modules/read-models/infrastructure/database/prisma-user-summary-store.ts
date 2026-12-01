import type { Prisma, PrismaClient } from "../../../../generated/prisma/client.ts";
import { escapeLike } from "../../../../shared/database/escape-like.ts";
import type { ListQuery } from "../../../../shared/pagination.ts";
import type {
  ProjectionOutcome,
  UserChange,
  UserSummary,
  UserSummaryPage,
  UserSummaryStore,
} from "../../application/ports/user-summary-store.ts";

/** Nombre con el que este consumidor se anota en `processed_messages`. */
const CONSUMER = "user-summaries";

/**
 * Almacén de `user_summaries` con Prisma. Cada cambio se aplica en una transacción que también anota el
 * mensaje como procesado: si ya estaba, no hace nada; si es más viejo que lo guardado, lo ignora.
 */
export class PrismaUserSummaryStore implements UserSummaryStore {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  apply(change: UserChange): Promise<ProjectionOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const marked = await tx.processedMessage.createMany({
        data: [{ consumer: CONSUMER, messageId: change.messageId }],
        skipDuplicates: true,
      });
      if (marked.count === 0) return "duplicate";

      if (change.kind === "delete") {
        await tx.userSummary.deleteMany({ where: { publicId: change.publicId } });
        return "applied";
      }

      const { summary, occurredAt } = change;
      const newer = await tx.userSummary.updateMany({
        where: { publicId: summary.publicId, sourceUpdatedAt: { lt: occurredAt } },
        data: {
          email: summary.email,
          firstName: summary.firstName,
          lastName: summary.lastName,
          status: summary.status,
          sourceUpdatedAt: occurredAt,
        },
      });
      if (newer.count > 0) return "applied";

      const known = await tx.userSummary.findUnique({
        where: { publicId: summary.publicId },
        select: { publicId: true },
      });
      if (known) return "stale";

      await tx.userSummary.create({ data: { ...summary, sourceUpdatedAt: occurredAt } });
      return "applied";
    });
  }

  async list(query: ListQuery): Promise<UserSummaryPage> {
    const where = toWhere(query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.userSummary.findMany({
        where,
        orderBy: [
          ...query.sort.map(({ field, direction }) => ({ [field]: direction })),
          { publicId: "asc" },
        ],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.userSummary.count({ where }),
    ]);
    const items: UserSummary[] = rows.map((row) => ({
      publicId: row.publicId,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      status: row.status,
    }));
    return { items, total };
  }
}

/** `q` busca en correo, nombre y apellido (sin distinguir mayúsculas, con `%` y `_` literales). */
function toWhere(query: ListQuery): Prisma.UserSummaryWhereInput {
  const where: Prisma.UserSummaryWhereInput = {};
  if (query.q) {
    const contains = { contains: escapeLike(query.q), mode: "insensitive" as const };
    where.OR = [{ email: contains }, { firstName: contains }, { lastName: contains }];
  }
  const status = query.filters.status;
  if (typeof status === "string") where.status = status;
  return where;
}
