import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./frameworks/express/app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import {
  checkDefaultCredentials,
  createFirebaseAuth,
  FirebaseIdentityProvider,
} from "./frameworks/identity/firebase-identity-provider.ts";
import type { IdentityProvider } from "./use-cases/auth/ports/identity-provider.ts";
import { CreateUserAsAdmin } from "./use-cases/auth/create-user-as-admin.use-case.ts";
import { SyncAccountStatus } from "./use-cases/auth/sync-account-status.ts";
import { SyncRoleClaims } from "./use-cases/auth/sync-role-claims.ts";
import { VerifyIdentity } from "./use-cases/auth/verify-identity.use-case.ts";
import { RegisterUser } from "./use-cases/auth/register-user.use-case.ts";
import { createAuthRouter } from "./frameworks/express/routes/auth.routes.ts";
import { PrismaReadinessProbe } from "./frameworks/database/prisma-readiness-probe.ts";
import { PrismaUserRepository } from "./frameworks/database/prisma-user.repository.ts";
import { AUTH_PERMISSIONS } from "./use-cases/auth/permissions.ts";
import { AssignUserRoles } from "./use-cases/auth/assign-user-roles.use-case.ts";
import { CreateSuperAdmin } from "./use-cases/auth/create-super-admin.use-case.ts";
import { GetUserAccess } from "./use-cases/auth/get-user-access.use-case.ts";
import { CheckPermission } from "./use-cases/auth/check-permission.use-case.ts";
import { CreateRole } from "./use-cases/auth/create-role.use-case.ts";
import { DeleteRole } from "./use-cases/auth/delete-role.use-case.ts";
import { GetRole } from "./use-cases/auth/get-role.use-case.ts";
import { IdentifyUser } from "./use-cases/auth/identify-user.use-case.ts";
import { ListPermissions } from "./use-cases/auth/list-permissions.use-case.ts";
import { ListRoles } from "./use-cases/auth/list-roles.use-case.ts";
import { UpdateRole } from "./use-cases/auth/update-role.use-case.ts";
import { ProtectSuperAdmins } from "./use-cases/auth/protect-super-admins.use-case.ts";
import { PrismaRoleRepository } from "./frameworks/database/prisma-role.repository.ts";
import { requireAuth, type SessionAuth } from "./frameworks/express/middlewares/require-auth.ts";
import { createSessionRouter } from "./frameworks/express/routes/session.routes.ts";
import { CreateSession } from "./use-cases/auth/create-session.use-case.ts";
import { EndAllSessions } from "./use-cases/auth/end-all-sessions.use-case.ts";
import { IdentifySession } from "./use-cases/auth/identify-session.use-case.ts";
import { createPermissionGuard } from "./frameworks/express/middlewares/require-permission.ts";
import { createRolesRouter } from "./frameworks/express/routes/roles.routes.ts";
import { USERS_PERMISSIONS } from "./use-cases/users/permissions.ts";
import { UpdateUserProfile } from "./use-cases/users/update-user-profile.use-case.ts";
import { ChangeUserStatus } from "./use-cases/users/change-user-status.use-case.ts";
import { GetUser } from "./use-cases/users/get-user.use-case.ts";
import { ListUsers } from "./use-cases/users/list-users.use-case.ts";
import { createUsersRouter } from "./frameworks/express/routes/users.routes.ts";
import { PermissionRegistry } from "./use-cases/permissions/permission.ts";
import { AUTH_SETTING, AUTH_SETTINGS } from "./use-cases/auth/settings.ts";
import { defaultRegistrationRoleCheck } from "./use-cases/auth/setting-checks.ts";
import { SettingsRegistrationPolicy } from "./use-cases/auth/settings-registration-policy.ts";
import { SETTINGS_PERMISSIONS } from "./use-cases/settings/permissions.ts";
import { ListSettings } from "./use-cases/settings/list-settings.use-case.ts";
import { ResetSetting } from "./use-cases/settings/reset-setting.use-case.ts";
import type { SettingChecks } from "./use-cases/settings/setting-checks.ts";
import { SettingRegistry } from "./use-cases/settings/setting.ts";
import { SettingViewBuilder } from "./use-cases/settings/setting-view.ts";
import { SettingsService } from "./use-cases/settings/settings-service.ts";
import { UpdateSetting } from "./use-cases/settings/update-setting.use-case.ts";
import { PrismaSettingsRepository } from "./frameworks/database/prisma-settings.repository.ts";
import { createSettingsRouter } from "./frameworks/express/routes/settings.routes.ts";
// start-stack:imports

export interface CompositionOverrides {
  /** Sustituye al proveedor de identidad (Firebase). Las pruebas pasan uno en memoria. */
  identity?: IdentityProvider;
}

/**
 * Raíz de composición: el único lugar que conoce todas las capas. Crea los detalles (base de
 * datos, criptografía, log), se los entrega a los casos de uso a través de sus puertos y monta
 * los controladores sobre Express.
 */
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

  // Catálogo de permisos: cada funcionalidad declara los suyos y aquí se reúnen. Una nueva solo
  // tiene que añadir su lista para que aparezca en la gestión de roles.
  const permissions = new PermissionRegistry([
    ...AUTH_PERMISSIONS,
    ...USERS_PERMISSIONS,
    ...SETTINGS_PERMISSIONS,
    // start-stack:permissions
  ]);
  const roles = new PrismaRoleRepository(prisma);

  // Ajustes de la aplicación: el catálogo vive en el código (cada grupo de casos de uso declara los suyos), la BD guarda
  // solo los valores que alguien cambió y `.env` aporta el valor inicial de los que lo definen.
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
  const registrationPolicy = new SettingsRegistrationPolicy({
    settings,
    roles,
    checkDefaultRole,
    logger,
  });
  const settingViews = new SettingViewBuilder({ roles, checks: settingChecks });
  const getUserAccess = new GetUserAccess({ roles, registry: permissions });
  const getUser = new GetUser({ users });
  // Los claims son solo una pista para el front: si fallan se registra y no se revierte nada.
  const logSyncFailure = (error: unknown, userPublicId: string) =>
    logger.error({ err: error, userPublicId }, "could not sync the identity provider");
  const claims = new SyncRoleClaims({ users, roles, identity, onError: logSyncFailure });
  // Con SESSION_COOKIE_ENABLED, además del Bearer se admite una cookie de sesión de Firebase.
  const session: SessionAuth | undefined = env.SESSION_COOKIE_ENABLED
    ? {
        identifySession: new IdentifySession({ sessions: identity, users }),
        cookie: { secure: env.NODE_ENV === "production" },
        allowedOrigins: env.CORS_ORIGINS,
      }
    : undefined;
  const authenticate = requireAuth({
    identifyUser: new IdentifyUser({ accessTokens: identity, users }),
    session,
  });
  const authorize = createPermissionGuard({
    checkPermission: new CheckPermission({ registry: permissions, getUserAccess }),
  });

  const updateUserProfile = new UpdateUserProfile({ users });
  const authRouter = createAuthRouter({
    registerUser: new RegisterUser({
      users,
      policy: registrationPolicy,
      requireEmailVerified: env.FIREBASE_REQUIRE_EMAIL_VERIFIED,
    }),
    getUserAccess,
    authenticate,
    updateUserProfile,
    verifyIdentity: new VerifyIdentity({ accessTokens: identity }),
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
    listPermissions: new ListPermissions({ registry: permissions }),
    listRoles: new ListRoles({ roles, registry: permissions }),
    getRole: new GetRole({ roles, registry: permissions }),
    createRole: new CreateRole({ roles, registry: permissions }),
    updateRole: new UpdateRole({ roles, registry: permissions, claims }),
    deleteRole: new DeleteRole({ roles, claims }),
    getUser,
    getUserAccess,
    assignUserRoles: new AssignUserRoles({ users, roles, getUserAccess, claims }),
  });
  const usersRouter = createUsersRouter({
    authenticate,
    authorize,
    listUsers: new ListUsers({ users }),
    getUser,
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
