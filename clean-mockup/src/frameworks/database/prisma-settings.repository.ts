import { Prisma, type PrismaClient } from "../../generated/prisma/client.ts";
import type {
  SettingsRepository,
  StoredSetting,
} from "../../use-cases/settings/ports/settings.repository.ts";

const WITH_ACTOR = { updatedBy: { select: { publicId: true, email: true } } } as const;

interface Row {
  key: string;
  value: Prisma.JsonValue;
  updatedAt: Date;
  updatedBy: { publicId: string; email: string } | null;
}

function toStored(row: Row): StoredSetting {
  return { key: row.key, value: row.value, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

/** Un valor `null` de JSON se guarda con `Prisma.JsonNull` (un `null` de TypeScript sería «sin valor» de la columna). */
function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
}

export class PrismaSettingsRepository implements SettingsRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async findAll(): Promise<StoredSetting[]> {
    const rows = await this.prisma.appSetting.findMany({ include: WITH_ACTOR });
    return rows.map(toStored);
  }

  async upsert(key: string, value: unknown, actorPublicId: string | null): Promise<StoredSetting> {
    const actor = actorPublicId ? { connect: { publicId: actorPublicId } } : { disconnect: true };
    const row = await this.prisma.appSetting.upsert({
      where: { key },
      create: {
        key,
        value: toJson(value),
        ...(actorPublicId ? { updatedBy: { connect: { publicId: actorPublicId } } } : {}),
      },
      update: { value: toJson(value), updatedBy: actor },
      include: WITH_ACTOR,
    });
    return toStored(row);
  }

  async delete(key: string): Promise<void> {
    await this.prisma.appSetting.deleteMany({ where: { key } });
  }
}
