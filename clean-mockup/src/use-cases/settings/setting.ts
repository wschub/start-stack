import type { Locale } from "../../entities/locale.ts";

/** Lo único que se exige a un esquema de valor: validar y decir si es válido (cualquier esquema de zod lo cumple). */
export interface SettingSchema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false };
}

/** `role` es el `publicId` de un rol (o null): la interfaz lo muestra con el nombre. */
export type SettingType = "boolean" | "string" | "number" | "enum" | "role";

/**
 * Un ajuste de negocio, no secreto, que un administrador puede cambiar sin redesplegar. Cada módulo declara los
 * suyos en `application/settings.ts` y composition.ts los reúne en un `SettingRegistry` (igual que los permisos).
 * La BD solo guarda el valor que alguien cambió; el resto sale de `.env` (valor inicial) o del `default`.
 */
export interface SettingDefinition {
  /** snake_case estable: `public_registration`. */
  key: string;
  type: SettingType;
  /** Pantalla o sección donde se agrupa. */
  group: string;
  default: unknown;
  /**
   * Valor que se usa si la BD no responde y no hay ningún valor en memoria. Debe ser el lado seguro (p. ej.
   * el registro público, cerrado), no un reflejo de `.env` ni del `default`.
   */
  failSafe: unknown;
  /** Única validación del valor (API y lectura de la BD). */
  schema: SettingSchema;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
  /** Valores admitidos de un `enum`. */
  options?: readonly string[];
  /** Variable de `.env` que da el valor inicial mientras nadie lo cambie en la aplicación. */
  envVar?: string;
}

const KEY = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
/** Un ajuste no puede ser un secreto: una definición cuyo `envVar` lo parezca es un error de programación. */
const SECRET_LIKE = /SECRET|PASSWORD|TOKEN|PRIVATE|CREDENTIAL|DATABASE|_KEY$|^JWT_|^FIREBASE_/i;

export function defineSettings(
  definitions: readonly SettingDefinition[],
): readonly SettingDefinition[] {
  return definitions;
}

export interface SettingGroup {
  group: string;
  settings: readonly SettingDefinition[];
}

/** Catálogo de todos los ajustes. Falla al arrancar si hay claves mal formadas o repetidas, o valores que no cumplen su esquema. */
export class SettingRegistry {
  private readonly byKey = new Map<string, SettingDefinition>();

  constructor(definitions: readonly SettingDefinition[]) {
    for (const definition of definitions) {
      const { key } = definition;
      if (!KEY.test(key)) {
        throw new Error(`Invalid setting key "${key}": expected snake_case`);
      }
      if (this.byKey.has(key)) throw new Error(`Duplicate setting key "${key}"`);
      for (const field of ["default", "failSafe"] as const) {
        if (!definition.schema.safeParse(definition[field]).success) {
          throw new Error(`The ${field} of setting "${key}" does not satisfy its own schema`);
        }
      }
      if (definition.type === "enum" && (definition.options?.length ?? 0) === 0) {
        throw new Error(`The enum setting "${key}" needs options`);
      }
      if (definition.envVar !== undefined && SECRET_LIKE.test(definition.envVar)) {
        throw new Error(
          `Setting "${key}" reads ${definition.envVar}: secrets belong in .env, not in settings`,
        );
      }
      this.byKey.set(key, definition);
    }
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  get(key: string): SettingDefinition | undefined {
    return this.byKey.get(key);
  }

  list(): SettingDefinition[] {
    return [...this.byKey.values()];
  }

  /** Ajustes agrupados, en el orden en que se registraron. */
  groups(): SettingGroup[] {
    const groups = new Map<string, SettingDefinition[]>();
    for (const definition of this.byKey.values()) {
      const items = groups.get(definition.group) ?? [];
      items.push(definition);
      groups.set(definition.group, items);
    }
    return [...groups].map(([group, settings]) => ({ group, settings }));
  }
}
