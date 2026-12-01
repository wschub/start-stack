/** Qué permite hoy el registro público. Los casos de uso lo consumen; lo implementa un adaptador que lee los ajustes. */
export interface RegistrationPolicy {
  /** ¿Está abierto el registro? Se consulta en cada petición. */
  isOpen(): Promise<boolean>;
  /**
   * Da a la cuenta recién creada el rol por defecto. Nunca hace fallar el registro: si el rol ya no existe o no es
   * utilizable, la cuenta queda sin rol y se escribe un aviso.
   */
  assignDefaultRole(userPublicId: string): Promise<void>;
}
