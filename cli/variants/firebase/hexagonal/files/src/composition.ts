import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import { RegisterUser } from "./modules/auth/application/use-cases/register-user.use-case.ts";
import { createAuthRouter } from "./modules/auth/presentation/routes/auth.routes.ts";
import { PrismaReadinessProbe } from "./modules/health/infrastructure/database/prisma-readiness-probe.ts";
import { PrismaUserRepository } from "./modules/users/infrastructure/database/prisma-user.repository.ts";
import { AUTH_PERMISSIONS } from "./modules/auth/application/permissions.ts";
import { CreateUserAsAdmin } from "./modules/auth/application/use-cases/create-user-as-admin.use-case.ts";
import { SyncAccountStatus } from "./modules/auth/application/use-cases/sync-account-status.use-case.ts";
import { SyncRoleClaims } from "./modules/auth/application/use-cases/sync-role-claims.use-case.ts";
import {
  checkDefaultCredentials,
  createFirebaseAuth,
  FirebaseIdentityProvider,
} from "./modules/auth/infrastructure/identity/firebase-identity-provider.ts";
import type { IdentityProvider } from "./modules/auth/application/ports/identity-provider.ts";
import { AssignUserRoles } from "./modules/auth/application/use-cases/assign-user-roles.use-case.ts";
import { CreateSuperAdmin } from "./modules/auth/application/use-cases/create-super-admin.use-case.ts";
import { GetUserAccess } from "./modules/auth/application/use-cases/get-user-access.use-case.ts";
import { ManageRoles } from "./modules/auth/application/use-cases/manage-roles.use-case.ts";
import { ProtectSuperAdmins } from "./modules/auth/application/use-cases/protect-super-admins.use-case.ts";
import { PrismaRoleRepository } from "./modules/auth/infrastructure/database/prisma-role.repository.ts";
import {
  authenticatedUser,
  requireAuth,
  type SessionAuth,
} from "./modules/auth/presentation/middlewares/require-auth.ts";
import { createSessionRouter } from "./modules/auth/presentation/routes/session.routes.ts";
import { CreateSession } from "./modules/auth/application/use-cases/create-session.use-case.ts";
import { EndAllSessions } from "./modules/auth/application/use-cases/end-all-sessions.use-case.ts";
import { createPermissionGuard } from "./modules/auth/presentation/middlewares/require-permission.ts";
import { createRolesRouter } from "./modules/auth/presentation/routes/roles.routes.ts";
import { USERS_PERMISSIONS } from "./modules/users/application/permissions.ts";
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

/** Raíz de composición: el único lugar donde se conectan los adaptadores con los casos de uso. */
export interface CompositionOverrides {
  /** Sustituye al proveedor de identidad (Firebase). Las pruebas pasan uno en memoria. */
  identity?: IdentityProvider;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  const users = new PrismaUserRepository(prisma);
  // Quién es el usuario lo decide Firebase; los roles y permisos viven en la base de datos.
  const identity =
    overrides.identity ??
    new FirebaseIdentityProvider({
      auth: createFirebaseAuth(
        {
          useDefaultCredentials: env.FIREBASE_USE_DEFAULT_CREDENTIALS,
          projectId: env.FIREBASE_PROJECT_ID,
          clientEmail: env.FIREBASE_CLIENT_EMAIL,
          privateKey: env.FIREBASE_PRIVATE_KEY,
        },
        logger,
      ),
      checkRevoked: env.FIREBASE_CHECK_REVOKED,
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
  // Con SESSION_COOKIE_ENABLED, además del Bearer se admite una cookie de sesión de Firebase.
  const session: SessionAuth | undefined = env.SESSION_COOKIE_ENABLED
    ? {
        sessions: identity,
        cookie: { secure: env.NODE_ENV === "production" },
        allowedOrigins: env.CORS_ORIGINS,
      }
    : undefined;
  const authenticate = requireAuth({ accessTokens: identity, users, session });
  // Los claims son solo una pista para el front: si fallan se registra y no se revierte nada.
  const logSyncFailure = (error: unknown, userPublicId: string) =>
    logger.error({ err: error, userPublicId }, "could not sync the identity provider");
  const claims = new SyncRoleClaims({ users, roles, identity, onError: logSyncFailure });
  const authorize = createPermissionGuard({ registry: permissions, getUserAccess });

  const updateUserProfile = new UpdateUserProfile({ users });
  const authRouter = createAuthRouter({
    registerUser: new RegisterUser({
      users,
      policy: registrationPolicy,
      requireEmailVerified: env.FIREBASE_REQUIRE_EMAIL_VERIFIED,
    }),
    getUserAccess,
    accessTokens: identity,
    users,
    session,
    updateUserProfile,
    registrationPolicy,
  });

  const sessionRouters = session
    ? [
        createSessionRouter({
          authenticate,
          cookie: session.cookie,
          allowedOrigins: session.allowedOrigins,
          createSession: new CreateSession({
            sessions: identity,
            users,
            ttlSeconds: env.SESSION_COOKIE_TTL_SECONDS,
          }),
          endAllSessions: new EndAllSessions({ identity, users }),
        }),
      ]
    : [];

  const rolesRouter = createRolesRouter({
    authenticate,
    authorize,
    registry: permissions,
    manageRoles: new ManageRoles({ roles, registry: permissions, claims }),
    getUserAccess,
    assignUserRoles: new AssignUserRoles({ users, roles, getUserAccess, claims }),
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
      accounts: new SyncAccountStatus({ identity, onError: logSyncFailure }),
    }),
    updateUserProfile,
    createUserAsAdmin: new CreateUserAsAdmin({ users, roles, identity, getUserAccess, claims }),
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
      ...sessionRouters,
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
    createSuperAdmin: new CreateSuperAdmin({ users, roles, identity, claims }),
    /** Con las credenciales del entorno, comprueba al arrancar que sirven (la cuenta de servicio la valida env). */
    checkIdentityCredentials: async () => {
      if (!env.FIREBASE_USE_DEFAULT_CREDENTIALS || overrides.identity) return;
      await checkDefaultCredentials({ projectId: env.FIREBASE_PROJECT_ID });
    },
    // start-stack:returns
  };
}
