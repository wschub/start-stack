/**
 * Comprobaciones de negocio de un valor que el esquema no puede hacer (p. ej. «el rol existe y es de solo lectura»).
 * Devuelven el código del problema, o `null` si el valor es aceptable. Se usan al escribir el ajuste, al
 * listarlo (aviso si dejó de cumplirse) y en el momento de usarlo.
 */
export type SettingCheck = (value: unknown) => Promise<string | null>;
export type SettingChecks = ReadonlyMap<string, SettingCheck>;
