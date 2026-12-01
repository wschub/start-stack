import {
  createRegistrationPolicy,
  type RegistrationPolicy,
} from "../../src/services/registration-policy.ts";
import { defaultRegistrationRoleCheck } from "../../src/services/default-registration-role-check.ts";
import { AUTH_SETTING, AUTH_SETTINGS } from "../../src/services/auth-settings.ts";
import type {
  SettingActor,
  SettingsRepository,
  StoredSetting,
} from "../../src/data/repositories/settings.repository.ts";
import {
  createSettingsService,
  type SettingsService,
} from "../../src/services/settings.service.ts";
import type { SettingChecks } from "../../src/lib/settings/setting-checks.ts";
import { SettingRegistry } from "../../src/lib/settings/setting.ts";
import type { WarnLogger } from "../../src/lib/settings/settings-reader.ts";
import type { RoleRepository } from "../../src/data/repositories/role.repository.ts";
import type { InMemoryUserRepository } from "./fakes.ts";

export const testSettingRegistry = () => new SettingRegistry([...AUTH_SETTINGS]);

/** Un logger que recuerda lo que se avisó, para comprobar los `warn`. */
export class RecordingLogger implements WarnLogger {
  readonly warnings: { context: Record<string, unknown>; message: string }[] = [];
  warn(context: Record<string, unknown>, message: string): void {
    this.warnings.push({ context, message });
  }
}

export class InMemorySettingsRepository implements SettingsRepository {
  readonly rows = new Map<string, StoredSetting>();
  reads = 0;
  /** Si es true, `findAll` falla (BD caída). */
  failing = false;
  /** Usuarios conocidos para resolver quién cambió el valor. */
  constructor(private readonly users?: InMemoryUserRepository) {}

  async findAll(): Promise<StoredSetting[]> {
    this.reads++;
    if (this.failing) throw new Error("connection lost");
    return [...this.rows.values()];
  }

  async upsert(key: string, value: unknown, actorPublicId: string | null): Promise<StoredSetting> {
    const user = actorPublicId ? await this.users?.findByPublicId(actorPublicId) : null;
    const updatedBy: SettingActor | null = user
      ? { publicId: user.publicId, email: user.email }
      : actorPublicId
        ? { publicId: actorPublicId, email: "actor@example.com" }
        : null;
    const row: StoredSetting = { key, value, updatedAt: new Date(), updatedBy };
    this.rows.set(key, row);
    return row;
  }

  async delete(key: string): Promise<void> {
    this.rows.delete(key);
  }
}

export interface TestSettings {
  repo: InMemorySettingsRepository;
  service: SettingsService;
  logger: RecordingLogger;
  registry: SettingRegistry;
  checks: SettingChecks;
  policy: RegistrationPolicy;
  /** Avanza el reloj de la caché (ms). */
  advance(ms: number): void;
}

/** Un `SettingsService` real sobre un repositorio en memoria, con reloj controlable y TTL de 5 s. */
export function testSettings(
  options: {
    /** Valor inicial de `.env` para el registro público. */
    env?: boolean;
    roles?: RoleRepository;
    users?: InMemoryUserRepository;
    ttlMs?: number;
  } = {},
): TestSettings {
  let clock = 1_000_000;
  const repo = new InMemorySettingsRepository(options.users);
  const logger = new RecordingLogger();
  const registry = testSettingRegistry();
  const roles =
    options.roles ?? ({ findByPublicId: async () => null } as unknown as RoleRepository);
  const checkDefaultRole = defaultRegistrationRoleCheck(roles);
  const checks: SettingChecks = new Map([[AUTH_SETTING.defaultRegistrationRole, checkDefaultRole]]);
  const service = createSettingsService({
    repo,
    registry,
    roles,
    checks,
    envValues: options.env === undefined ? {} : { [AUTH_SETTING.publicRegistration]: options.env },
    ttlMs: options.ttlMs ?? 5000,
    logger,
    now: () => clock,
  });
  return {
    repo,
    service,
    logger,
    registry,
    checks,
    policy: createRegistrationPolicy({ settings: service, roles, checkDefaultRole, logger }),
    advance: (ms) => {
      clock += ms;
    },
  };
}

/** Una política de registro lista para los tests de HTTP: abierta o cerrada desde `.env`. */
export function registrationPolicy(
  open: boolean,
  roles?: RoleRepository,
): { policy: RegistrationPolicy; settings: TestSettings } {
  const settings = testSettings({ env: open, ...(roles ? { roles } : {}) });
  return { policy: settings.policy, settings };
}
