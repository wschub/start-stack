import { Prisma, type PrismaClient } from "../../../../generated/prisma/client.ts";
import { escapeLike } from "../../../../shared/database/escape-like.ts";
import {
  assertNotLastActiveSuperAdmin,
  lockUser,
} from "../../../../shared/database/super-admin-lock.ts";
import type { ListQuery } from "../../../../shared/pagination.ts";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { Role, roleNameKey } from "../../domain/entities/role.ts";
import type { RoleRepository } from "../../domain/repositories/role.repository.ts";

interface RoleRow {
  publicId: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
  permissions: { permission: string }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WITH_PERMISSIONS = {
  permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
} as const;
/** Primero los roles de sistema y después el resto por nombre. */
const ORDER = [{ isSystem: "desc" }, { name: "asc" }] as const;

function toDomain(row: RoleRow): Role {
  return Role.restore({
    publicId: row.publicId,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    permissions: row.permissions.map((item) => item.permission),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function isPrismaError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export class PrismaRoleRepository implements RoleRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async add(role: Role): Promise<void> {
    try {
      await this.prisma.role.create({
        data: {
          publicId: role.publicId,
          name: role.name,
          nameKey: roleNameKey(role.name),
          description: role.description,
          isSystem: role.isSystem,
          createdAt: role.createdAt,
          updatedAt: role.updatedAt,
          permissions: { create: role.permissions.map((permission) => ({ permission })) },
        },
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        throw new AppError("conflict", { code: "ROLE_NAME_TAKEN", cause: error });
      }
      throw error;
    }
  }

  /** Guarda solo lo que cambia; si cambian los permisos, la lista se sustituye en la misma transacción. */
  async update(role: Role): Promise<void> {
    const { permissions, ...data } = role.changes();
    try {
      await this.prisma.role.update({
        where: { publicId: role.publicId },
        data: {
          ...data,
          ...(data.name === undefined ? {} : { nameKey: roleNameKey(data.name) }),
          ...(permissions === undefined
            ? {}
            : {
                permissions: {
                  deleteMany: {},
                  create: permissions.map((permission) => ({ permission })),
                },
              }),
        },
      });
    } catch (error) {
      if (isPrismaError(error, "P2002")) {
        throw new AppError("conflict", { code: "ROLE_NAME_TAKEN", cause: error });
      }
      if (isPrismaError(error, "P2025")) {
        throw new AppError("not_found", { code: "ROLE_NOT_FOUND", cause: error });
      }
      throw error;
    }
  }

  async remove(publicId: string): Promise<void> {
    if (!UUID.test(publicId)) return;
    await this.prisma.role.deleteMany({ where: { publicId } });
  }

  async findByPublicId(publicId: string): Promise<Role | null> {
    if (!UUID.test(publicId)) return null;
    const row = await this.prisma.role.findUnique({
      where: { publicId },
      include: WITH_PERMISSIONS,
    });
    return row ? toDomain(row) : null;
  }

  async findByName(name: string): Promise<Role | null> {
    const row = await this.prisma.role.findUnique({
      where: { nameKey: roleNameKey(name) },
      include: WITH_PERMISSIONS,
    });
    return row ? toDomain(row) : null;
  }

  async list(): Promise<Role[]> {
    const rows = await this.prisma.role.findMany({
      include: WITH_PERMISSIONS,
      orderBy: [...ORDER],
    });
    return rows.map(toDomain);
  }

  async search(query: ListQuery): Promise<{ items: Role[]; total: number }> {
    const conditions: Prisma.RoleWhereInput[] = [];
    if (query.q) {
      const contains = { contains: escapeLike(query.q), mode: "insensitive" } as const;
      conditions.push({ OR: [{ name: contains }, { description: contains }] });
    }
    if (typeof query.filters.isSystem === "boolean") {
      conditions.push({ isSystem: query.filters.isSystem });
    }
    const where: Prisma.RoleWhereInput = conditions.length > 0 ? { AND: conditions } : {};
    const sortable = ["name", "createdAt", "updatedAt", "isSystem"];
    const orderBy: Prisma.RoleOrderByWithRelationInput[] = [
      ...query.sort
        .filter((criterion) => sortable.includes(criterion.field))
        .map((criterion) => ({ [criterion.field]: criterion.direction })),
      { id: "asc" },
    ];
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.role.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: WITH_PERMISSIONS,
      }),
      this.prisma.role.count({ where }),
    ]);
    return { items: rows.map(toDomain), total };
  }

  async findByUser(userPublicId: string): Promise<Role[]> {
    if (!UUID.test(userPublicId)) return [];
    const rows = await this.prisma.role.findMany({
      where: { users: { some: { user: { publicId: userPublicId } } } },
      include: WITH_PERMISSIONS,
      orderBy: [...ORDER],
    });
    return rows.map(toDomain);
  }

  async setUserRoles(userPublicId: string, rolePublicIds: readonly string[]): Promise<void> {
    const ids = rolePublicIds.filter((id) => UUID.test(id));
    await this.prisma.$transaction(async (tx) => {
      const user = UUID.test(userPublicId) ? await lockUser(tx, userPublicId) : null;
      if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });
      // Bloqueados para que nadie los borre antes de asignarlos; uno que ya no exista no se asigna.
      const roles = await tx.$queryRaw<{ id: number; superAdmin: boolean }[]>`
        SELECT "id", "isSystem" AND "name" = 'SUPER_ADMIN' AS "superAdmin" FROM "roles"
        WHERE "publicId" = ANY(${ids}::uuid[]) ORDER BY "id" FOR KEY SHARE`;
      if (!roles.some((role) => role.superAdmin)) await assertNotLastActiveSuperAdmin(tx, user);
      await tx.userRole.deleteMany({ where: { userId: user.id } });
      await tx.userRole.createMany({
        data: roles.map((role) => ({ userId: user.id, roleId: role.id })),
      });
    });
  }

  async findUserIdsByRole(rolePublicId: string): Promise<string[]> {
    if (!UUID.test(rolePublicId)) return [];
    const rows = await this.prisma.userRole.findMany({
      where: { role: { publicId: rolePublicId } },
      select: { user: { select: { publicId: true } } },
    });
    return rows.map((row) => row.user.publicId);
  }

  async countUsers(rolePublicIds: readonly string[]): Promise<Map<string, number>> {
    const ids = rolePublicIds.filter((id) => UUID.test(id));
    const counts = new Map(rolePublicIds.map((id) => [id, 0]));
    if (ids.length === 0) return counts;
    const rows = await this.prisma.role.findMany({
      where: { publicId: { in: ids } },
      select: { publicId: true, _count: { select: { users: true } } },
    });
    for (const row of rows) counts.set(row.publicId, row._count.users);
    return counts;
  }
}
