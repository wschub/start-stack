import type { RefreshToken } from "../../../entities/refresh-token.ts";

export interface RefreshTokenRepository {
  /**
   * Guarda la primera sesión de una familia, solo si la contraseña sigue siendo la que se comprobó. Devuelve false si
   * ha cambiado mientras tanto.
   */
  open(token: RefreshToken, passwordHash: string): Promise<boolean>;
  findByHash(tokenHash: string): Promise<RefreshToken | null>;
  /**
   * Marca el token como usado y guarda el siguiente de su familia, o no hace ninguna de las dos cosas. Devuelve false si
   * otro uso se adelantó o si la sesión se cerró.
   */
  rotate(tokenHash: string, next: RefreshToken, at: Date): Promise<boolean>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
  /** Revoca todas las sesiones abiertas de un usuario. */
  revokeAllForUser(userPublicId: string, at: Date): Promise<void>;
  /** Borra los tokens que expiraron estrictamente antes de la fecha dada y devuelve cuántos. */
  deleteExpired(before: Date): Promise<number>;
}
