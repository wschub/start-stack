import type { ListQuery } from "../../../../shared/pagination.ts";
import type { User } from "../aggregates/user.ts";

/**
 * Lo que se pide al listar usuarios. Filtros admitidos: `status` ("ACTIVE" | "INACTIVE"), `role` (nombre de
 * un rol) y `createdAt` (rango de fechas). Ordenables: createdAt, updatedAt, email, firstName, lastName, status.
 */
export type UserListQuery = ListQuery;

/** Un usuario con los nombres de sus roles: es una proyección de lectura, el usuario no conoce sus roles. */
export interface UserListItem {
  user: User;
  roles: string[];
}

export interface UserPage {
  items: UserListItem[];
  /** Total de usuarios que cumplen la búsqueda y los filtros, en todas las páginas. */
  total: number;
}

export interface UserRepository {
  /**
   * Guarda un usuario nuevo y publica sus eventos de dominio.
   * Lanza AppError conflict EMAIL_ALREADY_EXISTS si el email ya existe.
   */
  add(user: User): Promise<void>;
  findByEmail(email: string): Promise<User | null>;
  findByPublicId(publicId: string): Promise<User | null>;
  /**
   * Guarda los cambios de un usuario existente y publica sus eventos de dominio.
   * Lanza AppError not_found USER_NOT_FOUND si no existe, y conflict LAST_SUPER_ADMIN si al desactivarlo no quedaría
   * ningún superadministrador activo.
   * Con `expectedPasswordHash` guarda solo si la contraseña sigue siendo esa; si ha cambiado, lanza AppError
   * unauthenticated PASSWORD_CHANGED.
   */
  update(user: User, expectedPasswordHash?: string): Promise<void>;
  /** Página de usuarios según la consulta; el orden de empate es estable. */
  list(query: UserListQuery): Promise<UserPage>;
}
