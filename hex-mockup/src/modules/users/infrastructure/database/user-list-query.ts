import type { Prisma } from "../../../../generated/prisma/client.ts";
import { escapeLike } from "../../../../shared/database/escape-like.ts";
import type { ListQuery } from "../../../../shared/pagination.ts";
import { roleNameKey } from "../../../auth/domain/entities/role.ts";

/** Columnas por las que se puede ordenar. La lista blanca de la API es la misma; esto es el segundo cerrojo. */
const SORTABLE = ["createdAt", "updatedAt", "email", "firstName", "lastName", "status"] as const;
type SortableField = (typeof SORTABLE)[number];

const isSortable = (field: string): field is SortableField =>
  (SORTABLE as readonly string[]).includes(field);

/** Traduce la búsqueda y los filtros del listado a un `where` de Prisma. */
export function toUserWhere(query: ListQuery): Prisma.UserWhereInput {
  const conditions: Prisma.UserWhereInput[] = [];

  if (query.q) {
    const contains = { contains: escapeLike(query.q), mode: "insensitive" } as const;
    conditions.push({
      OR: [{ email: contains }, { firstName: contains }, { lastName: contains }],
    });
  }
  const { status, role, createdAt } = query.filters;
  if (status === "ACTIVE" || status === "INACTIVE") conditions.push({ status });
  if (typeof role === "string") {
    conditions.push({ roles: { some: { role: { nameKey: roleNameKey(role) } } } });
  }
  if (typeof createdAt === "object") {
    conditions.push({
      createdAt: {
        ...(createdAt.from ? { gte: createdAt.from } : {}),
        ...(createdAt.to ? { lte: createdAt.to } : {}),
      },
    });
  }
  return conditions.length > 0 ? { AND: conditions } : {};
}

/** Orden pedido más `id` como desempate: dos peticiones iguales dan siempre el mismo orden. */
export function toUserOrderBy(query: ListQuery): Prisma.UserOrderByWithRelationInput[] {
  const order: Prisma.UserOrderByWithRelationInput[] = query.sort
    .filter((criterion) => isSortable(criterion.field))
    .map((criterion) => ({ [criterion.field]: criterion.direction }));
  return [...order, { id: "asc" }];
}
