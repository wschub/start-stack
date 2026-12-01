import type { User } from "../../domain/entities/user.entity.ts";

/**
 * Avisa de que el estado de un usuario cambió, para que quien gestiona su identidad (auth) lo refleje
 * fuera. El módulo users no sabe de proveedores. Se llama cuando el cambio ya está guardado y no debe
 * lanzar: el estado de la base es la autoridad.
 */
export interface AccountStatusSync {
  statusChanged(user: User): Promise<void>;
}
