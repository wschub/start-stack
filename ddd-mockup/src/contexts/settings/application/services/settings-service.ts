import { AppError } from "../../../../shared/errors/app-error.ts";
import type { SettingDefinition, SettingRegistry } from "../../../../shared/settings/setting.ts";
import type { SettingsReader, WarnLogger } from "../../../../shared/settings/settings-reader.ts";
import type {
  SettingActor,
  SettingsRepository,
  StoredSetting,
} from "../ports/settings.repository.ts";

export type SettingSource = "db" | "env" | "default";

export interface ResolvedSetting {
  definition: SettingDefinition;
  value: unknown;
  source: SettingSource;
  updatedAt: Date | null;
  updatedBy: SettingActor | null;
}

export interface SettingsServiceOptions {
  repo: SettingsRepository;
  registry: SettingRegistry;
  /** Valores iniciales leídos de `.env` (solo los que se definieron): clave del ajuste → valor. */
  envValues?: Readonly<Record<string, unknown>>;
  /** Cuánto dura la caché en memoria (ms). 0 = leer siempre. */
  ttlMs: number;
  logger: WarnLogger;
  now?: () => number;
}

/**
 * Valor vigente de cada ajuste: BD → `.env` → default. Cada proceso guarda una copia en memoria durante `ttlMs`:
 * una escritura local la actualiza al instante y las demás instancias convergen en como máximo un TTL. Si la BD
 * falla se sirve el último valor conocido; sin ninguno, el `failSafe` de la definición (no `.env`).
 */
export class SettingsService implements SettingsReader {
  private readonly repo: SettingsRepository;
  private readonly registry: SettingRegistry;
  private readonly envValues: Readonly<Record<string, unknown>>;
  private readonly ttlMs: number;
  private readonly logger: WarnLogger;
  private readonly now: () => number;
  private rows: Map<string, StoredSetting> | null = null;
  private loadedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(options: SettingsServiceOptions) {
    this.repo = options.repo;
    this.registry = options.registry;
    this.envValues = options.envValues ?? {};
    this.ttlMs = options.ttlMs;
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
  }

  async get(key: string): Promise<unknown> {
    return (await this.resolve(key)).value;
  }

  async resolve(key: string): Promise<ResolvedSetting> {
    const definition = this.definitionOf(key);
    await this.ensureFresh();
    if (this.rows === null) {
      // Sin BD y sin nada en memoria: el lado seguro de la definición, avisando de qué clave es.
      this.logger.warn(
        { setting: key },
        "settings unavailable and no cached value: using the fail-safe value",
      );
      return {
        definition,
        value: definition.failSafe,
        source: "default",
        updatedAt: null,
        updatedBy: null,
      };
    }
    return this.resolveFrom(definition, this.rows);
  }

  async resolveAll(): Promise<ResolvedSetting[]> {
    await this.ensureFresh();
    return this.registry.list().map((definition) => {
      if (this.rows === null) {
        this.logger.warn(
          { setting: definition.key },
          "settings unavailable and no cached value: using the fail-safe value",
        );
        return {
          definition,
          value: definition.failSafe,
          source: "default" as const,
          updatedAt: null,
          updatedBy: null,
        };
      }
      return this.resolveFrom(definition, this.rows);
    });
  }

  /** Guarda el valor (ya validado) y actualiza la caché local al instante. */
  async set(key: string, value: unknown, actorPublicId: string | null): Promise<ResolvedSetting> {
    this.definitionOf(key);
    const stored = await this.repo.upsert(key, value, actorPublicId);
    if (this.rows) this.rows.set(key, stored);
    return this.resolve(key);
  }

  /** Quita el valor guardado: la clave vuelve a `.env` o al default. */
  async reset(key: string): Promise<ResolvedSetting> {
    this.definitionOf(key);
    await this.repo.delete(key);
    this.rows?.delete(key);
    return this.resolve(key);
  }

  private definitionOf(key: string): SettingDefinition {
    const definition = this.registry.get(key);
    if (!definition) throw new AppError("not_found", { code: "SETTING_NOT_FOUND" });
    return definition;
  }

  private resolveFrom(
    definition: SettingDefinition,
    rows: Map<string, StoredSetting>,
  ): ResolvedSetting {
    const row = rows.get(definition.key);
    if (row) {
      if (definition.schema.safeParse(row.value).success) {
        return {
          definition,
          value: row.value,
          source: "db",
          updatedAt: row.updatedAt,
          updatedBy: row.updatedBy,
        };
      }
      // Un valor guardado que ya no cumple el esquema (p. ej. cambió el catálogo) se ignora, no rompe nada.
      this.logger.warn(
        { setting: definition.key },
        "stored setting value does not satisfy its schema: ignoring it",
      );
    }
    const fromEnv = this.envValues[definition.key];
    if (fromEnv !== undefined && definition.schema.safeParse(fromEnv).success) {
      return { definition, value: fromEnv, source: "env", updatedAt: null, updatedBy: null };
    }
    return {
      definition,
      value: definition.default,
      source: "default",
      updatedAt: null,
      updatedBy: null,
    };
  }

  private async ensureFresh(): Promise<void> {
    if (this.rows !== null && this.now() - this.loadedAt < this.ttlMs) return;
    // Una sola lectura en vuelo, aunque lleguen muchas peticiones a la vez.
    this.inflight ??= this.refresh().finally(() => {
      this.inflight = null;
    });
    await this.inflight;
  }

  private async refresh(): Promise<void> {
    try {
      const stored = await this.repo.findAll();
      this.rows = new Map(stored.map((row) => [row.key, row]));
    } catch (error) {
      this.logger.warn(
        { err: error, cached: this.rows !== null },
        "could not read the settings table",
      );
      // Con copia previa se sigue sirviendo (y se espera un TTL antes de reintentar); sin ella, `rows` es null.
    }
    this.loadedAt = this.now();
  }
}
