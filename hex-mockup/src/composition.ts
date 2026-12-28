import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import { ChangePassword } from "./modules/auth/application/use-cases/change-password.use-case.ts";
import { AuthenticateUser } from "./modules/auth/application/use-cases/authenticate-user.use-case.ts";
import { IssueSession } from "./modules/auth/application/use-cases/issue-session.use-case.ts";
import type { PasswordResetNotifier } from "./modules/auth/application/ports/password-reset-notifier.ts";
import { PurgeExpiredPasswordResets } from "./modules/auth/application/use-cases/purge-expired-password-resets.use-case.ts";
import { PurgeExpiredRefreshTokens } from "./modules/auth/application/use-cases/purge-expired-refresh-tokens.use-case.ts";
import { RefreshSession } from "./modules/auth/application/use-cases/refresh-session.use-case.ts";
import { RegisterUser } from "./modules/auth/application/use-cases/register-user.use-case.ts";
import { RequestPasswordReset } from "./modules/auth/application/use-cases/request-password-reset.use-case.ts";
import { ResetPassword } from "./modules/auth/application/use-cases/reset-password.use-case.ts";
import { RevokeSession } from "./modules/auth/application/use-cases/revoke-session.use-case.ts";
import { PrismaPasswordResetRepository } from "./modules/auth/infrastructure/database/prisma-password-reset.repository.ts";
import { PrismaRefreshTokenRepository } from "./modules/auth/infrastructure/database/prisma-refresh-token.repository.ts";
import { LogPasswordResetNotifier } from "./modules/auth/infrastructure/notifications/log-password-reset-notifier.ts";
import { Argon2PasswordHasher } from "./modules/auth/infrastructure/security/argon2-password-hasher.ts";
import { JoseAccessTokenService } from "./modules/auth/infrastructure/security/jose-access-token-service.ts";
import { createAuthRouter } from "./modules/auth/presentation/routes/auth.routes.ts";
import { createPasswordRouter } from "./modules/auth/presentation/routes/password.routes.ts";
import { createSessionRouter } from "./modules/auth/presentation/routes/session.routes.ts";
import { PrismaReadinessProbe } from "./modules/health/infrastructure/database/prisma-readiness-probe.ts";
import { PrismaUserRepository } from "./modules/users/infrastructure/database/prisma-user.repository.ts";
import { AUTH_PERMISSIONS } from "./modules/auth/application/permissions.ts";
import { AssignUserRoles } from "./modules/auth/application/use-cases/assign-user-roles.use-case.ts";
import { CreateSuperAdmin } from "./modules/auth/application/use-cases/create-super-admin.use-case.ts";
import { GetUserAccess } from "./modules/auth/application/use-cases/get-user-access.use-case.ts";
import { ManageRoles } from "./modules/auth/application/use-cases/manage-roles.use-case.ts";
import { ProtectSuperAdmins } from "./modules/auth/application/use-cases/protect-super-admins.use-case.ts";
import { PrismaRoleRepository } from "./modules/auth/infrastructure/database/prisma-role.repository.ts";
import {
  authenticatedUser,
  requireAuth,
} from "./modules/auth/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "./modules/auth/presentation/middlewares/require-permission.ts";
import { createRolesRouter } from "./modules/auth/presentation/routes/roles.routes.ts";
import { USERS_PERMISSIONS } from "./modules/users/application/permissions.ts";
import { CreateUserAsAdmin } from "./modules/auth/application/use-cases/create-user-as-admin.use-case.ts";
import { UpdateUserProfile } from "./modules/users/application/use-cases/update-user-profile.use-case.ts";
import { ChangeUserStatus } from "./modules/users/application/use-cases/change-user-status.use-case.ts";
import { GetUser } from "./modules/users/application/use-cases/get-user.use-case.ts";
import { ListUsers } from "./modules/users/application/use-cases/list-users.use-case.ts";
import { createUsersRouter } from "./modules/users/presentation/routes/users.routes.ts";
import { PermissionRegistry } from "./shared/permissions/permission.ts";
import { AUTH_SETTING, AUTH_SETTINGS } from "./modules/auth/application/settings.ts";
import { RegistrationPolicy } from "./modules/auth/application/registration-policy.ts";
import { defaultRegistrationRoleCheck } from "./modules/auth/application/setting-checks.ts";
import { SETTINGS_PERMISSIONS } from "./modules/settings/application/permissions.ts";
import type { SettingChecks } from "./modules/settings/application/setting-checks.ts";
import { SettingViewBuilder } from "./modules/settings/application/setting-view.ts";
import { SettingsService } from "./modules/settings/application/settings-service.ts";
import { ListSettings } from "./modules/settings/application/use-cases/list-settings.use-case.ts";
import { ResetSetting } from "./modules/settings/application/use-cases/reset-setting.use-case.ts";
import { UpdateSetting } from "./modules/settings/application/use-cases/update-setting.use-case.ts";
import { PrismaSettingsRepository } from "./modules/settings/infrastructure/database/prisma-settings.repository.ts";
import { createSettingsRouter } from "./modules/settings/presentation/routes/settings.routes.ts";
import { SettingRegistry } from "./shared/settings/setting.ts";
// start-stack:imports

/** El código de 6 dígitos caduca antes que el enlace: es más fácil de adivinar. */
const MAX_RESET_CODE_SECONDS = 10 * 60;

/** Raíz de composición: el único lugar donde se conectan los adaptadores con los casos de uso. */
export interface CompositionOverrides {
  /** Sustituye al adaptador que escribe en el log (por ejemplo, por uno que envíe correo). */
  passwordResetNotifier?: PasswordResetNotifier;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  const users = new PrismaUserRepository(prisma);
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
  const roles = new PrismaRoleRepository(prisma);

  // Ajustes de la aplicación: el catálogo vive en el código (cada módulo declara los suyos), la BD guarda solo los
  // valores que alguien cambió y `.env` aporta el valor inicial de los que lo definen.
  const settingRegistry = new SettingRegistry([
    ...AUTH_SETTINGS,
    // start-stack:settings
  ]);
  const settings = new SettingsService({
    repo: new PrismaSettingsRepository(prisma),
    registry: settingRegistry,
    envValues: {
      ...(env.PUBLIC_REGISTRATION === undefined
        ? {}
        : { [AUTH_SETTING.publicRegistration]: env.PUBLIC_REGISTRATION }),
    },
    ttlMs: env.SETTINGS_CACHE_TTL_SECONDS * 1000,
    logger,
  });
  const checkDefaultRole = defaultRegistrationRoleCheck(roles);
  const settingChecks: SettingChecks = new Map([
    [AUTH_SETTING.defaultRegistrationRole, checkDefaultRole],
    // start-stack:setting-checks
  ]);
  const registrationPolicy = new RegistrationPolicy({ settings, roles, checkDefaultRole, logger });
  const settingViews = new SettingViewBuilder({ roles, checks: settingChecks });
  const getUserAccess = new GetUserAccess({ roles, registry: permissions });
  const authenticate = requireAuth({ accessTokens, users });
  const authorize = createPermissionGuard({ registry: permissions, getUserAccess });

  const issueSession = new IssueSession({
    tokens: refreshTokens,
    accessTokens,
    refreshTtlSeconds: env.REFRESH_TOKEN_EXPIRATION_TIME,
  });
  const refreshCookie = {
    secure: env.NODE_ENV === "production",
    sameSite: env.COOKIE_SAME_SITE,
  } as const;

  const updateUserProfile = new UpdateUserProfile({ users });
  const authRouter = createAuthRouter({
    registerUser: new RegisterUser({ users, hasher, policy: registrationPolicy }),
    authenticateUser: new AuthenticateUser({ users, hasher }),
    issueSession,
    getUserAccess,
    accessTokens,
    users,
    updateUserProfile,
    changePassword: new ChangePassword({ users, refreshTokens, hasher }),
    registrationPolicy,
    refreshCookie,
  });
  const sessionRouter = createSessionRouter({
    refreshSession: new RefreshSession({ tokens: refreshTokens, users, issueSession }),
    revokeSession: new RevokeSession({ tokens: refreshTokens }),
    refreshCookie,
    allowedOrigins: env.CORS_ORIGINS,
  });

  const passwordRouter = createPasswordRouter({
    requestPasswordReset: new RequestPasswordReset({
      users,
      resets: passwordResets,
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
    }),
    resetPassword: new ResetPassword({ users, resets: passwordResets, refreshTokens, hasher }),
  });

  const rolesRouter = createRolesRouter({
    authenticate,
    authorize,
    registry: permissions,
    manageRoles: new ManageRoles({ roles, registry: permissions }),
    getUserAccess,
    assignUserRoles: new AssignUserRoles({ users, roles, getUserAccess }),
    users,
  });
  const usersRouter = createUsersRouter({
    authenticate,
    authorize,
    currentUserId: (res) => authenticatedUser(res).publicId,
    listUsers: new ListUsers({ users }),
    getUser: new GetUser({ users }),
    changeUserStatus: new ChangeUserStatus({
      users,
      guard: new ProtectSuperAdmins({ getUserAccess }),
    }),
    updateUserProfile,
    createUserAsAdmin: new CreateUserAsAdmin({ users, roles, hasher, getUserAccess }),
  });

  const settingsRouter = createSettingsRouter({
    authenticate,
    authorize,
    currentUserId: (res) => authenticatedUser(res).publicId,
    listSettings: new ListSettings({ settings, views: settingViews }),
    updateSetting: new UpdateSetting({
      settings,
      registry: settingRegistry,
      checks: settingChecks,
      views: settingViews,
    }),
    resetSetting: new ResetSetting({ settings, views: settingViews }),
  });

  // start-stack:wiring

  const app = createApp({
    readinessProbes: [new PrismaReadinessProbe(prisma)],
    routers: [
      authRouter,
      sessionRouter,
      passwordRouter,
      rolesRouter,
      settingsRouter,
      // start-stack:read-routes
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
    purgeExpiredTokens: new PurgeExpiredRefreshTokens({ tokens: refreshTokens }),
    createSuperAdmin: new CreateSuperAdmin({ users, roles, hasher }),
    purgeExpiredPasswordResets: new PurgeExpiredPasswordResets({ resets: passwordResets }),
    // start-stack:returns
  };
}
