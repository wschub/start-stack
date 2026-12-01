import type { SettingSchema } from "./setting.ts";

/**
 * Los esquemas de valor de los ajustes, sin librerías: en Clean Architecture los casos de uso no dependen de zod
 * (eso es de la capa de adaptadores). Cumplen la misma interfaz `SettingSchema` que un esquema de zod.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const valid = (data: unknown) => ({ success: true as const, data });
const invalid = () => ({ success: false as const });

export const settingSchemas = {
  boolean: (): SettingSchema => ({
    safeParse: (value) => (typeof value === "boolean" ? valid(value) : invalid()),
  }),
  string: (options: { max?: number } = {}): SettingSchema => ({
    safeParse: (value) =>
      typeof value === "string" && value.length <= (options.max ?? 500) ? valid(value) : invalid(),
  }),
  number: (options: { min?: number; max?: number } = {}): SettingSchema => ({
    safeParse: (value) =>
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= (options.min ?? Number.MIN_SAFE_INTEGER) &&
      value <= (options.max ?? Number.MAX_SAFE_INTEGER)
        ? valid(value)
        : invalid(),
  }),
  enum: (options: readonly [string, ...string[]]): SettingSchema => ({
    safeParse: (value) =>
      typeof value === "string" && options.includes(value) ? valid(value) : invalid(),
  }),
  /** El `publicId` (UUID) de un rol, o null para «ninguno». */
  roleOrNull: (): SettingSchema => ({
    safeParse: (value) =>
      value === null || (typeof value === "string" && UUID.test(value)) ? valid(value) : invalid(),
  }),
};
