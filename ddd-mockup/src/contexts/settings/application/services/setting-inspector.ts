/**
 * Lo que un contexto sabe de un valor que el esquema no puede comprobar (p. ej. «el rol existe y es de solo lectura»).
 * El contexto de ajustes no conoce los modelos de los demás: cada contexto aporta su inspector y composition.ts los reúne.
 */
export interface SettingInspector {
  /** Código del problema del valor, o `null` si es aceptable. Se usa al escribir, al listar y al usar el ajuste. */
  check(value: unknown): Promise<string | null>;
  /** Texto legible del valor (p. ej. el nombre del rol), o `null` si no se puede resolver. */
  label?(value: unknown): Promise<string | null>;
}

export type SettingInspectors = ReadonlyMap<string, SettingInspector>;
