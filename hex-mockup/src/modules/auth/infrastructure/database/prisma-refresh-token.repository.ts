import type { Prisma, PrismaClient } from "../../../../generated/prisma/client.ts";
import type { RefreshToken } from "../../domain/entities/refresh-token.ts";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.ts";
import { lockUser } from "../../../../shared/database/super-admin-lock.ts";

async function insert(tx: Prisma.TransactionClient, token: RefreshToken): Promise<void> {
  await tx.refreshToken.create({
    data: {
      tokenHash: token.tokenHash,
      familyId: token.familyId,
      expiresAt: token.expiresAt,
      usedAt: token.usedAt,
      revokedAt: token.revokedAt,
      createdAt: token.createdAt,
      user: { connect: { publicId: token.userPublicId } },
    },
  });
}

export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async open(token: RefreshToken, passwordHash: string): Promise<boolean> {
    return this.oneAtATime(token.userPublicId, async (tx) => {
      const user = await tx.user.findFirst({
        where: { publicId: token.userPublicId, passwordHash },
        select: { id: true },
      });
      if (!user) return false;
      await insert(tx, token);
      return true;
    });
  }

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { publicId: true } } },
    });
    if (!row) return null;
    return {
      tokenHash: row.tokenHash,
      familyId: row.familyId,
      userPublicId: row.user.publicId,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  async rotate(tokenHash: string, next: RefreshToken, at: Date): Promise<boolean> {
    return this.oneAtATime(next.userPublicId, async (tx) => {
      const used = await tx.refreshToken.updateMany({
        where: { tokenHash, usedAt: null, revokedAt: null },
        data: { usedAt: at },
      });
      if (used.count !== 1) return false;
      await insert(tx, next);
      return true;
    });
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    const token = await this.prisma.refreshToken.findFirst({
      where: { familyId },
      select: { user: { select: { publicId: true } } },
    });
    if (!token) return;
    await this.oneAtATime(token.user.publicId, async (tx) => {
      await tx.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: at },
      });
    });
  }

  async revokeAllForUser(userPublicId: string, at: Date): Promise<void> {
    await this.oneAtATime(userPublicId, async (tx) => {
      await tx.refreshToken.updateMany({
        where: { user: { publicId: userPublicId }, revokedAt: null },
        data: { revokedAt: at },
      });
    });
  }

  async deleteExpired(before: Date): Promise<number> {
    const result = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: before } },
    });
    return result.count;
  }

  /** Abrir, renovar y cerrar sesiones de una persona va de uno en uno: cada operación ve terminada la anterior. */
  private oneAtATime<T>(
    userPublicId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userPublicId);
      return work(tx);
    });
  }
}
