import type { ListQuery } from "../../pagination/pagination.ts";
import type { Role } from "../../../entities/role.ts";

export interface RoleRepository {
  /** Guarda un rol nuevo. Lanza AppError conflict ROLE_NAME_TAKEN si el nombre ya existe. */
  add(role: Role): Promise<void>;
  /** Guarda los cambios de un rol. Lanza ROLE_NAME_TAKEN o not_found ROLE_NOT_FOUND. */
  update(role: Role): Promise<void>;
  /** Borra el rol y lo retira de todos los usuarios que lo tenían. */
  remove(publicId: string): Promise<void>;
  findByPublicId(publicId: string): Promise<Role | null>;
  findByName(name: string): Promise<Role | null>;
  /** Todos los roles: primero los de sistema y después el resto por nombre. */
  list(): Promise<Role[]>;
  /**
   * Página de roles según la consulta. Filtros: `isSystem` (booleano); `q` busca en nombre y descripción.
   * Ordenables: name, createdAt, updatedAt, isSystem.
   */
  search(query: ListQuery): Promise<{ items: Role[]; total: number }>;
  findByUser(userPublicId: string): Promise<Role[]>;
  /**
   * Sustituye los roles del usuario por los indicados. Lanza conflict LAST_SUPER_ADMIN si dejaría al sistema sin
   * superadministradores activos: lo comprueba al guardar, porque dos cambios a la vez pasarían una comprobación previa.
   */
  setUserRoles(userPublicId: string, rolePublicIds: readonly string[]): Promise<void>;
  /** publicId de todos los usuarios que tienen el rol (activos o no). */
  findUserIdsByRole(rolePublicId: string): Promise<string[]>;
  /** Cuántos usuarios (activos o no) tiene cada rol; un rol sin usuarios figura con 0. */
  countUsers(rolePublicIds: readonly string[]): Promise<Map<string, number>>;
}
