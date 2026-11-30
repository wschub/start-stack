import type { PrismaClient } from "../generated/prisma/client.ts";

/** Comprobación de la base de datos para `/health/ready`. */
export class PrismaReadinessProbe {
  readonly name = "database";
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async check(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }
}
