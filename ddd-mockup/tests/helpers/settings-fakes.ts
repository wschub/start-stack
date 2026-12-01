import { SettingsRegistrationPolicy } from "../../src/contexts/identity/application/services/settings-registration-policy.ts";
import { defaultRegistrationRoleInspector } from "../../src/contexts/identity/application/services/default-registration-role-inspector.ts";
import {
  AUTH_SETTING,
  AUTH_SETTINGS,
} from "../../src/contexts/identity/application/auth-settings.ts";
import type {
  SettingActor,
  SettingsRepository,
  StoredSetting,
} from "../../src/contexts/settings/application/ports/settings.repository.ts";
import { SettingsService } from "../../src/contexts/settings/application/services/settings-service.ts";
import type { SettingInspectors } from "../../src/contexts/settings/application/services/setting-inspector.ts";
import { SettingRegistry } from "../../src/shared/settings/setting.ts";
import type { WarnLogger } from "../../src/shared/settings/settings-reader.ts";
import type { RoleRepository } from "../../src/contexts/identity/domain/repositories/role.repository.ts";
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
  inspectors: SettingInspectors;
  policy: SettingsRegistrationPolicy;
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
  const service = new SettingsService({
    repo,
    registry,
    envValues: options.env === undefined ? {} : { [AUTH_SETTING.publicRegistration]: options.env },
    ttlMs: options.ttlMs ?? 5000,
    logger,
    now: () => clock,
  });
  const roles = options.roles ?? ({} as RoleRepository);
  const inspector = defaultRegistrationRoleInspector(roles);
  return {
    repo,
    service,
    logger,
    registry,
    inspectors: new Map([[AUTH_SETTING.defaultRegistrationRole, inspector]]),
    policy: new SettingsRegistrationPolicy({ settings: service, roles, inspector, logger }),
    advance: (ms) => {
      clock += ms;
    },
  };
}

/** Una política de registro lista para los tests de HTTP: abierta o cerrada desde `.env`. */
export function registrationPolicy(
  open: boolean,
  roles?: RoleRepository,
): { policy: SettingsRegistrationPolicy; settings: TestSettings } {
  const settings = testSettings({ env: open, ...(roles ? { roles } : {}) });
  return { policy: settings.policy, settings };
}
