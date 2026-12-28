import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import { AuthenticateUser } from "./contexts/identity/application/commands/authenticate-user.command.ts";
import { IssueSession } from "./contexts/identity/application/commands/issue-session.command.ts";
import type { PasswordResetNotifier } from "./contexts/identity/application/ports/password-reset-notifier.ts";
import { PurgeExpiredPasswordResets } from "./contexts/identity/application/commands/purge-expired-password-resets.command.ts";
import { PurgeExpiredRefreshTokens } from "./contexts/identity/application/commands/purge-expired-refresh-tokens.command.ts";
import { RefreshSession } from "./contexts/identity/application/commands/refresh-session.command.ts";
import { RegisterUser } from "./contexts/identity/application/commands/register-user.command.ts";
import { RequestPasswordReset } from "./contexts/identity/application/commands/request-password-reset.command.ts";
import { ResetPassword } from "./contexts/identity/application/commands/reset-password.command.ts";
import { RevokeSession } from "./contexts/identity/application/commands/revoke-session.command.ts";
import { PrismaPasswordResetRepository } from "./contexts/identity/infrastructure/database/prisma-password-reset.repository.ts";
import { PrismaRefreshTokenRepository } from "./contexts/identity/infrastructure/database/prisma-refresh-token.repository.ts";
import { LogPasswordResetNotifier } from "./contexts/identity/infrastructure/notifications/log-password-reset-notifier.ts";
import { Argon2PasswordHasher } from "./contexts/identity/infrastructure/security/argon2-password-hasher.ts";
import { JoseAccessTokenService } from "./contexts/identity/infrastructure/security/jose-access-token-service.ts";
import { ChangePassword } from "./contexts/identity/application/commands/change-password.command.ts";
import { createAuthRouter } from "./contexts/identity/presentation/routes/auth.routes.ts";
import { createPasswordRouter } from "./contexts/identity/presentation/routes/password.routes.ts";
import { createSessionRouter } from "./contexts/identity/presentation/routes/session.routes.ts";
import { PrismaReadinessProbe } from "./platform/health/infrastructure/database/prisma-readiness-probe.ts";
import { PrismaUserRepository } from "./contexts/identity/infrastructure/database/prisma-user.repository.ts";
import { AUTH_PERMISSIONS } from "./contexts/identity/application/auth-permissions.ts";
import { AssignUserRoles } from "./contexts/identity/application/commands/assign-user-roles.command.ts";
import { CreateSuperAdmin } from "./contexts/identity/application/commands/create-super-admin.command.ts";
import { GetUserAccess } from "./contexts/identity/application/queries/get-user-access.query.ts";
import { CreateRole } from "./contexts/identity/application/commands/create-role.command.ts";
import { DeleteRole } from "./contexts/identity/application/commands/delete-role.command.ts";
import { UpdateRole } from "./contexts/identity/application/commands/update-role.command.ts";
import { GetRole } from "./contexts/identity/application/queries/get-role.query.ts";
import { ListRoles } from "./contexts/identity/application/queries/list-roles.query.ts";
import { PrismaRoleRepository } from "./contexts/identity/infrastructure/database/prisma-role.repository.ts";
import {
  authenticatedUser,
  requireAuth,
} from "./contexts/identity/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "./contexts/identity/presentation/middlewares/require-permission.ts";
import { createRolesRouter } from "./contexts/identity/presentation/routes/roles.routes.ts";
import { USERS_PERMISSIONS } from "./contexts/identity/application/users-permissions.ts";
import { CreateUserAsAdmin } from "./contexts/identity/application/commands/create-user-as-admin.command.ts";
import { UpdateUserProfile } from "./contexts/identity/application/commands/update-user-profile.command.ts";
import { ChangeUserStatus } from "./contexts/identity/application/commands/change-user-status.command.ts";
import { GetUser } from "./contexts/identity/application/queries/get-user.query.ts";
import { ListUsers } from "./contexts/identity/application/queries/list-users.query.ts";
import { createUsersRouter } from "./contexts/identity/presentation/routes/users.routes.ts";
import { InProcessEventBus } from "./shared/events/event-bus.ts";
import { PermissionRegistry } from "./shared/permissions/permission.ts";
import { AUTH_SETTING, AUTH_SETTINGS } from "./contexts/identity/application/auth-settings.ts";
import { defaultRegistrationRoleInspector } from "./contexts/identity/application/services/default-registration-role-inspector.ts";
import { SettingsRegistrationPolicy } from "./contexts/identity/application/services/settings-registration-policy.ts";
import { ResetSetting } from "./contexts/settings/application/commands/reset-setting.command.ts";
import { UpdateSetting } from "./contexts/settings/application/commands/update-setting.command.ts";
import { SETTINGS_PERMISSIONS } from "./contexts/settings/application/settings-permissions.ts";
import { ListSettings } from "./contexts/settings/application/queries/list-settings.query.ts";
import type { SettingInspectors } from "./contexts/settings/application/services/setting-inspector.ts";
import { SettingViewBuilder } from "./contexts/settings/application/services/setting-view.ts";
import { SettingsService } from "./contexts/settings/application/services/settings-service.ts";
import { PrismaSettingsRepository } from "./contexts/settings/infrastructure/database/prisma-settings.repository.ts";
import { createSettingsRouter } from "./contexts/settings/presentation/routes/settings.routes.ts";
import { SettingRegistry } from "./shared/settings/setting.ts";
import { subscribeIdentityEventHandlers } from "./contexts/identity/application/event-handlers/subscribe.ts";
// start-stack:imports

/** El código de 6 dígitos caduca antes que el enlace: es más fácil de adivinar. */
const MAX_RESET_CODE_SECONDS = 10 * 60;

/** Raíz de composición: el único lugar donde se conectan los adaptadores con los comandos y las consultas. */
export interface CompositionOverrides {
  /** Sustituye al adaptador que escribe en el log (por ejemplo, por uno que envíe correo). */
  passwordResetNotifier?: PasswordResetNotifier;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  // Los repositorios publican en este bus los eventos de los agregados que guardan.
  const events = new InProcessEventBus();
  const users = new PrismaUserRepository(prisma, events);
  const refreshTokens = new PrismaRefreshTokenRepository(prisma);
  const passwordResets = new PrismaPasswordResetRepository(prisma, events);
  const hasher = new Argon2PasswordHasher();
  const accessTokens = new JoseAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    ttlSeconds: env.ACCESS_TOKEN_EXPIRATION_TIME,
  });

  // Catálogo de permisos: cada contexto declara los suyos y aquí se reúnen. Uno nuevo solo
  // tiene que añadir su lista para que aparezca en la gestión de roles.
  const permissions = new PermissionRegistry([
    ...AUTH_PERMISSIONS,
    ...USERS_PERMISSIONS,
    ...SETTINGS_PERMISSIONS,
    // start-stack:permissions
  ]);
  const roles = new PrismaRoleRepository(prisma);

  // Ajustes de la aplicación: el catálogo vive en el código (cada contexto declara los suyos), la BD guarda solo los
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
  // Cada contexto aporta lo que sabe de sus ajustes (el de ajustes no conoce sus modelos).
  const defaultRoleInspector = defaultRegistrationRoleInspector(roles);
  const settingInspectors: SettingInspectors = new Map([
    [AUTH_SETTING.defaultRegistrationRole, defaultRoleInspector],
    // start-stack:setting-checks
  ]);
  const registrationPolicy = new SettingsRegistrationPolicy({
    settings,
    roles,
    inspector: defaultRoleInspector,
    logger,
  });
  const settingViews = new SettingViewBuilder({ inspectors: settingInspectors });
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
    changePassword: new ChangePassword({ users, hasher }),
    registrationPolicy,
    refreshCookie,
  });
  const sessionRouter = createSessionRouter({
    refreshSession: new RefreshSession({ tokens: refreshTokens, users, issueSession }),
    revokeSession: new RevokeSession({ tokens: refreshTokens }),
    refreshCookie,
    allowedOrigins: env.CORS_ORIGINS,
  });

  subscribeIdentityEventHandlers(events, {
    // Adaptador sin envío: solo registra la solicitud (el enlace, solo con PASSWORD_RESET_LOG_LINK en local).
    // Sustitúyelo por uno que envíe correo antes de salir a producción.
    notifier:
      overrides.passwordResetNotifier ??
      new LogPasswordResetNotifier({
        logger,
        resetUrl: env.PASSWORD_RESET_URL,
        revealSecret: env.PASSWORD_RESET_LOG_LINK,
      }),
    refreshTokens,
  });

  const passwordRouter = createPasswordRouter({
    requestPasswordReset: new RequestPasswordReset({
      users,
      resets: passwordResets,
      linkTtlSeconds: env.PASSWORD_RESET_EXPIRATION_TIME,
      codeTtlSeconds: Math.min(env.PASSWORD_RESET_EXPIRATION_TIME, MAX_RESET_CODE_SECONDS),
    }),
    resetPassword: new ResetPassword({ users, resets: passwordResets, hasher }),
  });

  const rolesRouter = createRolesRouter({
    authenticate,
    authorize,
    registry: permissions,
    listRoles: new ListRoles({ roles, registry: permissions }),
    getRole: new GetRole({ roles, registry: permissions }),
    createRole: new CreateRole({ roles, registry: permissions }),
    updateRole: new UpdateRole({ roles, registry: permissions }),
    deleteRole: new DeleteRole({ roles }),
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
    changeUserStatus: new ChangeUserStatus({ users, roles }),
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
      inspectors: settingInspectors,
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
