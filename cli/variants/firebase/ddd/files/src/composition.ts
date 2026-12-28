import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import {
  checkDefaultCredentials,
  createFirebaseAuth,
  FirebaseIdentityProvider,
} from "./contexts/identity/infrastructure/identity/firebase-identity-provider.ts";
import type { IdentityProvider } from "./contexts/identity/application/ports/identity-provider.ts";
import { CreateUserAsAdmin } from "./contexts/identity/application/commands/create-user-as-admin.command.ts";
import { SyncRoleClaims } from "./contexts/identity/application/services/sync-role-claims.ts";
import { RegisterUser } from "./contexts/identity/application/commands/register-user.command.ts";
import { createAuthRouter } from "./contexts/identity/presentation/routes/auth.routes.ts";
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
  type SessionAuth,
} from "./contexts/identity/presentation/middlewares/require-auth.ts";
import { createSessionRouter } from "./contexts/identity/presentation/routes/session.routes.ts";
import { CreateSession } from "./contexts/identity/application/commands/create-session.command.ts";
import { EndAllSessions } from "./contexts/identity/application/commands/end-all-sessions.command.ts";
import { createPermissionGuard } from "./contexts/identity/presentation/middlewares/require-permission.ts";
import { createRolesRouter } from "./contexts/identity/presentation/routes/roles.routes.ts";
import { USERS_PERMISSIONS } from "./contexts/identity/application/users-permissions.ts";
import { UpdateUserProfile } from "./contexts/identity/application/commands/update-user-profile.command.ts";
import { ChangeUserStatus } from "./contexts/identity/application/commands/change-user-status.command.ts";
import { reenableAccount } from "./contexts/identity/application/event-handlers/sync-account-status.ts";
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

/** Raíz de composición: el único lugar donde se conectan los adaptadores con los comandos y las consultas. */
export interface CompositionOverrides {
  /** Sustituye al proveedor de identidad (Firebase). Las pruebas pasan uno en memoria. */
  identity?: IdentityProvider;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  // Los repositorios publican en este bus los eventos de los agregados que guardan.
  const events = new InProcessEventBus();
  const users = new PrismaUserRepository(prisma, events);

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
  // Los claims son solo una pista para el front: si fallan se registra y no se revierte nada.
  const logSyncFailure = (error: unknown, userPublicId: string) =>
    logger.error({ err: error, userPublicId }, "could not sync the identity provider");
  const claims = new SyncRoleClaims({ users, roles, identity, onError: logSyncFailure });
  // Con SESSION_COOKIE_ENABLED, además del Bearer se admite una cookie de sesión de Firebase.
  const session: SessionAuth | undefined = env.SESSION_COOKIE_ENABLED
    ? {
        sessions: identity,
        cookie: { secure: env.NODE_ENV === "production" },
        allowedOrigins: env.CORS_ORIGINS,
      }
    : undefined;
  const authenticate = requireAuth({ accessTokens: identity, users, session });
  const authorize = createPermissionGuard({ registry: permissions, getUserAccess });

  // El estado de la cuenta (activa o inactiva) se refleja en Firebase al reaccionar a `user.status_changed`.
  subscribeIdentityEventHandlers(events, { users, identity, onError: logSyncFailure });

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
    listRoles: new ListRoles({ roles, registry: permissions }),
    getRole: new GetRole({ roles, registry: permissions }),
    createRole: new CreateRole({ roles, registry: permissions }),
    updateRole: new UpdateRole({ roles, registry: permissions, claims }),
    deleteRole: new DeleteRole({ roles, claims }),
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
      roles,
      reenableAccount: reenableAccount({ identity, onError: logSyncFailure }),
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
