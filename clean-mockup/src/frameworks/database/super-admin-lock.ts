import { AppError } from "../../entities/errors/app-error.ts";

/** Lo único que hace falta de la transacción de Prisma. */
interface Transaction {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}

export interface LockedUser {
  id: number;
  status: string;
}

/**
 * Bloquea a la persona hasta que termine la transacción: los cambios que la bloquean van de uno en uno. No estorba a
 * quien solo la lee ni a quien guarda algo que apunta a ella (por eso `NO KEY`).
 */
export async function lockUser(tx: Transaction, publicId: string): Promise<LockedUser | null> {
  const [user] = await tx.$queryRaw<LockedUser[]>`
    SELECT "id", "status"::text AS "status" FROM "users"
    WHERE "publicId" = ${publicId}::uuid FOR NO KEY UPDATE`;
  return user ?? null;
}

/**
 * Lanza conflict LAST_SUPER_ADMIN si esta persona es el último superadministrador activo. Se llama justo antes de
 * quitarle el rol o desactivarla, en la misma transacción y con la persona ya bloqueada.
 *
 * Contar no basta: dos transacciones a la vez contarían dos y quitarían una cada una. Bloquear el rol las pone en fila,
 * y la segunda cuenta cuando la primera ya ha terminado. El orden es siempre persona, roles y rol de
 * superadministrador, para que nunca se esperen la una a la otra.
 */
export async function assertNotLastActiveSuperAdmin(
  tx: Transaction,
  user: LockedUser,
): Promise<void> {
  if (user.status !== "ACTIVE") return;
  const held = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."roleId"
    WHERE ur."userId" = ${user.id} AND r."isSystem" AND r."name" = 'SUPER_ADMIN'`;
  if (held.length === 0) return;

  await tx.$queryRaw`
    SELECT "id" FROM "roles" WHERE "isSystem" AND "name" = 'SUPER_ADMIN' FOR NO KEY UPDATE`;
  const active = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "user_roles" ur
    JOIN "roles" r ON r."id" = ur."roleId"
    JOIN "users" u ON u."id" = ur."userId"
    WHERE r."isSystem" AND r."name" = 'SUPER_ADMIN' AND u."status" = 'ACTIVE' LIMIT 2`;
  if (active.length <= 1) throw new AppError("conflict", { code: "LAST_SUPER_ADMIN" });
}
