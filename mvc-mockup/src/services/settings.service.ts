import { AppError } from "../lib/errors/app-error.ts";
import type { Locale } from "../lib/i18n/locale.ts";
import type { SettingChecks } from "../lib/settings/setting-checks.ts";
import type { SettingDefinition, SettingRegistry, SettingType } from "../lib/settings/setting.ts";
import type { WarnLogger } from "../lib/settings/settings-reader.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import type {
  SettingActor,
  SettingsRepository,
  StoredSetting,
} from "../data/repositories/settings.repository.ts";

export type SettingSource = "db" | "env" | "default";

export interface ResolvedSetting {
  definition: SettingDefinition;
  value: unknown;
  source: SettingSource;
  updatedAt: Date | null;
  updatedBy: SettingActor | null;
}

/** Un ajuste tal como lo devuelve la API, en el idioma de la petición. */
export interface SettingView {
  key: string;
  group: string;
  type: SettingType;
  value: unknown;
  /** Para un ajuste `role`: el nombre del rol, para que la interfaz no necesite `roles:read`. */
  valueLabel?: string | null;
  default: unknown;
  source: SettingSource;
  label: string;
  description: string;
  options?: readonly string[];
  envVar?: string;
  /** El valor guardado dejó de cumplir sus reglas (p. ej. el rol ya no existe o dejó de ser de solo lectura). */
  warning?: string;
  updatedAt: string | null;
  updatedBy: SettingActor | null;
}

export interface UpdateSettingInput {
  key: string;
  value: unknown;
  actorPublicId: string;
  locale: Locale;
}

export interface SettingsServiceDeps {
  repo: SettingsRepository;
  registry: SettingRegistry;
  roles: Pick<RoleRepository, "findByPublicId">;
  /** Comprobaciones de negocio por clave (p. ej. «el rol existe y es de solo lectura»). */
  checks: SettingChecks;
  /** Valores iniciales leídos de `.env` (solo los que se definieron): clave del ajuste → valor. */
  envValues?: Readonly<Record<string, unknown>>;
  /** Cuánto dura la caché en memoria (ms). 0 = leer siempre. */
  ttlMs: number;
  logger: WarnLogger;
  now?: () => number;
}

function invalidValue(code: string): AppError {
  return new AppError("validation", {
    code: "VALIDATION_ERROR",
    details: { issues: [{ field: "value", code }] },
  });
}

/**
 * Valor vigente de cada ajuste: BD → `.env` → default. Cada proceso guarda una copia en memoria durante `ttlMs`:
 * una escritura local la actualiza al instante y las demás instancias convergen en como máximo un TTL. Si la BD
 * falla se sirve el último valor conocido; sin ninguno, el `failSafe` de la definición (no `.env`).
 */
export function createSettingsService(deps: SettingsServiceDeps) {
  const { repo, registry, roles, checks, logger } = deps;
  const envValues = deps.envValues ?? {};
  const now = deps.now ?? Date.now;
  let rows: Map<string, StoredSetting> | null = null;
  let loadedAt = 0;
  let inflight: Promise<void> | null = null;

  function definitionOf(key: string): SettingDefinition {
    const definition = registry.get(key);
    if (!definition) throw new AppError("not_found", { code: "SETTING_NOT_FOUND" });
    return definition;
  }

  async function refresh(): Promise<void> {
    try {
      const stored = await repo.findAll();
      rows = new Map(stored.map((row) => [row.key, row]));
    } catch (error) {
      logger.warn({ err: error, cached: rows !== null }, "could not read the settings table");
      // Con copia previa se sigue sirviendo (y se espera un TTL antes de reintentar); sin ella, `rows` es null.
    }
    loadedAt = now();
  }

  async function ensureFresh(): Promise<void> {
    if (rows !== null && now() - loadedAt < deps.ttlMs) return;
    // Una sola lectura en vuelo, aunque lleguen muchas peticiones a la vez.
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    await inflight;
  }

  function failSafe(definition: SettingDefinition): ResolvedSetting {
    // Sin BD y sin nada en memoria: el lado seguro de la definición, avisando de qué clave es.
    logger.warn(
      { setting: definition.key },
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

  function resolveFrom(
    definition: SettingDefinition,
    from: Map<string, StoredSetting>,
  ): ResolvedSetting {
    const row = from.get(definition.key);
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
      logger.warn(
        { setting: definition.key },
        "stored setting value does not satisfy its schema: ignoring it",
      );
    }
    const fromEnv = envValues[definition.key];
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

  async function resolve(key: string): Promise<ResolvedSetting> {
    const definition = definitionOf(key);
    await ensureFresh();
    return rows === null ? failSafe(definition) : resolveFrom(definition, rows);
  }

  async function resolveAll(): Promise<ResolvedSetting[]> {
    await ensureFresh();
    return registry
      .list()
      .map((definition) => (rows === null ? failSafe(definition) : resolveFrom(definition, rows)));
  }

  async function toView(resolved: ResolvedSetting, locale: Locale): Promise<SettingView> {
    const { definition, value } = resolved;
    const view: SettingView = {
      key: definition.key,
      group: definition.group,
      type: definition.type,
      value,
      default: definition.default,
      source: resolved.source,
      label: definition.label[locale],
      description: definition.description[locale],
      updatedAt: resolved.updatedAt?.toISOString() ?? null,
      updatedBy: resolved.updatedBy,
    };
    if (definition.options) view.options = definition.options;
    if (definition.envVar) view.envVar = definition.envVar;
    if (definition.type === "role") {
      const role = typeof value === "string" ? await roles.findByPublicId(value) : null;
      view.valueLabel = role?.name ?? null;
    }
    const check = checks.get(definition.key);
    if (check && value !== null && value !== undefined) {
      const problem = await check(value);
      if (problem) view.warning = problem;
    }
    return view;
  }

  return {
    /** Valor vigente (BD → `.env` → default). Nunca falla: sin BD ni caché devuelve el valor `failSafe`. */
    get: async (key: string): Promise<unknown> => (await resolve(key)).value,
    resolve,
    resolveAll,

    /** Guarda el valor (ya validado) y actualiza la caché local al instante. */
    async set(key: string, value: unknown, actorPublicId: string | null): Promise<ResolvedSetting> {
      definitionOf(key);
      const stored = await repo.upsert(key, value, actorPublicId);
      if (rows) rows.set(key, stored);
      return resolve(key);
    },

    /** Quita el valor guardado: la clave vuelve a `.env` o al default. */
    async reset(key: string): Promise<ResolvedSetting> {
      definitionOf(key);
      await repo.delete(key);
      rows?.delete(key);
      return resolve(key);
    },

    /** `GET /settings`: todos los ajustes con textos en el idioma pedido. */
    async list(locale: Locale): Promise<SettingView[]> {
      return Promise.all((await resolveAll()).map((setting) => toView(setting, locale)));
    },

    /** `PATCH /settings/:key`: valida (esquema y reglas de negocio), guarda y devuelve el ajuste. */
    async update(input: UpdateSettingInput): Promise<SettingView> {
      const definition = definitionOf(input.key);
      const parsed = definition.schema.safeParse(input.value);
      if (!parsed.success) throw invalidValue("INVALID_SETTING_VALUE");
      const problem = await checks.get(definition.key)?.(parsed.data);
      if (problem) throw invalidValue(problem);
      const stored = await repo.upsert(definition.key, parsed.data, input.actorPublicId);
      if (rows) rows.set(definition.key, stored);
      return toView(await resolve(definition.key), input.locale);
    },

    /** `DELETE /settings/:key`: quita el valor guardado y devuelve el ajuste vigente. */
    async restore(key: string, locale: Locale): Promise<SettingView> {
      return toView(await this.reset(key), locale);
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
