/** Lo único que otros módulos necesitan de los ajustes: leer el valor vigente de una clave. */
export interface SettingsReader {
  /** Valor vigente (BD → `.env` → default). Nunca falla: sin BD ni caché devuelve el valor `failSafe`. */
  get(key: string): Promise<unknown>;
}

/** Lo que los casos de uso necesitan de un logger (compatible con pino). */
export interface WarnLogger {
  warn(context: Record<string, unknown>, message: string): void;
}
