import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import { PrismaReadinessProbe } from "./data/prisma-readiness-probe.ts";
import { PrismaPasswordResetRepository } from "./data/prisma-password-reset.repository.ts";
import { PrismaRefreshTokenRepository } from "./data/prisma-refresh-token.repository.ts";
import { PrismaRoleRepository } from "./data/prisma-role.repository.ts";
import { PrismaUserRepository } from "./data/prisma-user.repository.ts";
import { AUTH_PERMISSIONS } from "./permissions/auth.ts";
import { USERS_PERMISSIONS } from "./permissions/users.ts";
import { SETTINGS_PERMISSIONS } from "./permissions/settings.ts";
import { AUTH_SETTING, AUTH_SETTINGS } from "./services/auth-settings.ts";
import { defaultRegistrationRoleCheck } from "./services/default-registration-role-check.ts";
import { createRegistrationPolicy } from "./services/registration-policy.ts";
import { createSettingsService } from "./services/settings.service.ts";
import { PrismaSettingsRepository } from "./data/prisma-settings.repository.ts";
import { createSettingsRouter } from "./routes/settings.routes.ts";
import type { SettingChecks } from "./lib/settings/setting-checks.ts";
import { SettingRegistry } from "./lib/settings/setting.ts";
import { PermissionRegistry } from "./lib/permissions/permission.ts";
import type { PasswordResetNotifier } from "./lib/notifications/password-reset-notifier.ts";
import { LogPasswordResetNotifier } from "./lib/notifications/log-password-reset-notifier.ts";
import { Argon2PasswordHasher } from "./lib/security/argon2-password-hasher.ts";
import { JoseAccessTokenService } from "./lib/security/jose-access-token-service.ts";
import { authenticatedUser } from "./lib/http/locals.ts";
import { createAuthRouter } from "./routes/auth.routes.ts";
import { createPasswordRouter } from "./routes/password.routes.ts";
import { createRolesRouter } from "./routes/roles.routes.ts";
import { createSessionRouter } from "./routes/session.routes.ts";
import { createUsersRouter } from "./routes/users.routes.ts";
import { requireAuth } from "./middlewares/require-auth.ts";
import { createPermissionGuard } from "./middlewares/require-permission.ts";
import { createAuthService } from "./services/auth.service.ts";
import { createPasswordService } from "./services/password.service.ts";
import { createRolesService } from "./services/roles.service.ts";
import { createUsersService } from "./services/users.service.ts";
// start-stack:imports

/** El código de 6 dígitos caduca antes que el enlace: es más fácil de adivinar. */
const MAX_RESET_CODE_SECONDS = 10 * 60;

/** Raíz de composición: el único lugar donde se crean los repositorios y se conectan los servicios. */
export interface CompositionOverrides {
  /** Sustituye al notificador que escribe en el log (por ejemplo, por uno que envíe correo). */
  passwordResetNotifier?: PasswordResetNotifier;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  // Repositorios (la capa de datos). Los servicios los reciben; nada más toca Prisma.
  const users = new PrismaUserRepository(prisma);
  const roles = new PrismaRoleRepository(prisma);
  const refreshTokens = new PrismaRefreshTokenRepository(prisma);
  const passwordResets = new PrismaPasswordResetRepository(prisma);

  const hasher = new Argon2PasswordHasher();
  const accessTokens = new JoseAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    ttlSeconds: env.ACCESS_TOKEN_EXPIRATION_TIME,
  });

  // Catálogo de permisos: cada módulo declara los suyos y aquí se reúnen. Un módulo nuevo solo
  // tiene que añadir su lista para que aparezca en la gestión de roles.
  const permissions = new PermissionRegistry([
    ...AUTH_PERMISSIONS,
    ...USERS_PERMISSIONS,
    ...SETTINGS_PERMISSIONS,
    // start-stack:permissions
  ]);

  // Ajustes de la aplicación: el catálogo vive en el código (cada módulo declara los suyos), la BD guarda solo los
  // valores que alguien cambió y `.env` aporta el valor inicial de los que lo definen.
  const settingRegistry = new SettingRegistry([
    ...AUTH_SETTINGS,
    // start-stack:settings
  ]);
  const checkDefaultRole = defaultRegistrationRoleCheck(roles);
  const settingChecks: SettingChecks = new Map([
    [AUTH_SETTING.defaultRegistrationRole, checkDefaultRole],
    // start-stack:setting-checks
  ]);
  const settings = createSettingsService({
    repo: new PrismaSettingsRepository(prisma),
    registry: settingRegistry,
    roles,
    checks: settingChecks,
    envValues: {
      ...(env.PUBLIC_REGISTRATION === undefined
        ? {}
        : { [AUTH_SETTING.publicRegistration]: env.PUBLIC_REGISTRATION }),
    },
    ttlMs: env.SETTINGS_CACHE_TTL_SECONDS * 1000,
    logger,
  });
  const registrationPolicy = createRegistrationPolicy({
    settings,
    roles,
    checkDefaultRole,
    logger,
  });

  const rolesService = createRolesService({ roles, users, registry: permissions });
  const usersService = createUsersService({
    users,
    roles: rolesService,
    roleRepository: roles,
    hasher,
  });
  const auth = createAuthService({
    users,
    roles,
    refreshTokens,
    hasher,
    accessTokens,
    refreshTtlSeconds: env.REFRESH_TOKEN_EXPIRATION_TIME,
    registration: registrationPolicy,
  });
  const password = createPasswordService({
    users,
    resets: passwordResets,
    refreshTokens,
    hasher,
    // Adaptador sin envío: solo registra la solicitud (el enlace, solo con PASSWORD_RESET_LOG_LINK en local).
    // Sustitúyelo por uno que envíe correo antes de salir a producción.
    notifier:
      overrides.passwordResetNotifier ??
      new LogPasswordResetNotifier({
        logger,
        resetUrl: env.PASSWORD_RESET_URL,
        revealSecret: env.PASSWORD_RESET_LOG_LINK,
      }),
    linkTtlSeconds: env.PASSWORD_RESET_EXPIRATION_TIME,
    codeTtlSeconds: Math.min(env.PASSWORD_RESET_EXPIRATION_TIME, MAX_RESET_CODE_SECONDS),
  });

  const refreshCookie = {
    secure: env.NODE_ENV === "production",
    sameSite: env.COOKIE_SAME_SITE,
  } as const;
  const authenticate = requireAuth({ authenticate: auth.authenticateAccessToken });
  const authorize = createPermissionGuard({ registry: permissions, roles: rolesService });

  const authRouter = createAuthRouter({
    auth,
    roles: rolesService,
    users: usersService,
    registrationPolicy,
    refreshCookie,
  });
  const sessionRouter = createSessionRouter({
    auth,
    refreshCookie,
    allowedOrigins: env.CORS_ORIGINS,
  });
  const passwordRouter = createPasswordRouter({ password });
  const rolesRouter = createRolesRouter({
    roles: rolesService,
    authenticate,
    authorize,
  });
  const usersRouter = createUsersRouter({
    users: usersService,
    authenticate,
    authorize,
    currentUserId: (res) => authenticatedUser(res).publicId,
  });

  const settingsRouter = createSettingsRouter({ settings, authenticate, authorize });

  // start-stack:wiring

  const app = createApp({
    readinessProbes: [new PrismaReadinessProbe(prisma)],
    routers: [
      authRouter,
      sessionRouter,
      passwordRouter,
      rolesRouter,
      settingsRouter,
      usersRouter,
      // start-stack:routers
    ],
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    proxySecret: env.PROXY_SECRET,
    logger,
  });

  return {
    app,
    logger,
    shutdown: () => prisma.$disconnect(),
    purgeExpiredTokens: () => auth.purgeExpiredRefreshTokens(),
    createSuperAdmin: (input: Parameters<typeof auth.createSuperAdmin>[0]) =>
      auth.createSuperAdmin(input),
    purgeExpiredPasswordResets: () => password.purgeExpired(),
    // start-stack:returns
  };
}
