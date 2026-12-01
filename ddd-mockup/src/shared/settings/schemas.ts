import { z } from "zod";
import type { SettingSchema } from "./setting.ts";

/**
 * Los esquemas de valor de los ajustes. Viven en `shared` porque la capa de aplicación no importa librerías de
 * validación (R7): los módulos declaran sus ajustes con estos constructores, que devuelven esquemas de zod.
 */
export const settingSchemas = {
  boolean: (): SettingSchema => z.boolean(),
  string: (options: { max?: number } = {}): SettingSchema => z.string().max(options.max ?? 500),
  number: (options: { min?: number; max?: number } = {}): SettingSchema =>
    z
      .number()
      .min(options.min ?? Number.MIN_SAFE_INTEGER)
      .max(options.max ?? Number.MAX_SAFE_INTEGER),
  enum: (options: readonly [string, ...string[]]): SettingSchema => z.enum(options),
  /** El `publicId` (UUID) de un rol, o null para «ninguno». */
  roleOrNull: (): SettingSchema => z.uuid().nullable(),
};
