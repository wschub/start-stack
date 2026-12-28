import { PrismaPg } from "@prisma/adapter-pg";
import pino from "pino";
import { createApp } from "./app.ts";
import type { Env } from "./config/env.ts";
import { PrismaClient } from "./generated/prisma/client.ts";
import { PrismaReadinessProbe } from "./data/prisma-readiness-probe.ts";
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
import { authenticatedUser } from "./lib/http/locals.ts";
import { createAuthRouter } from "./routes/auth.routes.ts";
import { createRolesRouter } from "./routes/roles.routes.ts";
import { createUsersRouter } from "./routes/users.routes.ts";
import { requireAuth, type SessionAuth } from "./middlewares/require-auth.ts";
import { createSessionRouter } from "./routes/session.routes.ts";
import type { PublicUser } from "./services/public-user.ts";
import { createPermissionGuard } from "./middlewares/require-permission.ts";
import {
  checkDefaultCredentials,
  createFirebaseAuth,
  FirebaseIdentityProvider,
} from "./lib/identity/firebase-identity-provider.ts";
import type { IdentityProvider } from "./lib/identity/identity-provider.ts";
import { createIdentitySync } from "./services/identity-sync.service.ts";
import { createAuthService } from "./services/auth.service.ts";
import { createRolesService } from "./services/roles.service.ts";
import { createUsersService } from "./services/users.service.ts";
// start-stack:imports

/** Raíz de composición: el único lugar donde se crean los repositorios y se conectan los servicios. */
export interface CompositionOverrides {
  /** Sustituye al proveedor de identidad (Firebase). Las pruebas pasan uno en memoria. */
  identity?: IdentityProvider;
}

export function composeApp(env: Env, overrides: CompositionOverrides = {}) {
  const logger = pino({ level: env.LOG_LEVEL });
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  });

  // Repositorios (la capa de datos). Los servicios los reciben; nada más toca Prisma.
  const users = new PrismaUserRepository(prisma);
  const roles = new PrismaRoleRepository(prisma);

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

  // Los claims y el estado de la cuenta son solo un reflejo: si fallan se registra y no se revierte nada.
  const sync = createIdentitySync({
    users,
    roles,
    identity,
    onError: (error, userPublicId) =>
      logger.error({ err: error, userPublicId }, "could not sync the identity provider"),
  });
  const rolesService = createRolesService({ roles, users, registry: permissions, sync });
  const usersService = createUsersService({ users, roles: rolesService, accounts: sync });
  const auth = createAuthService({
    users,
    roles,
    identity,
    sync,
    access: rolesService.getUserAccess,
    requireEmailVerified: env.FIREBASE_REQUIRE_EMAIL_VERIFIED,
    sessionTtlSeconds: env.SESSION_COOKIE_TTL_SECONDS,
    registration: registrationPolicy,
  });

  // Con SESSION_COOKIE_ENABLED, además del Bearer se admite una cookie de sesión de Firebase.
  const session: SessionAuth<PublicUser> | undefined = env.SESSION_COOKIE_ENABLED
    ? {
        authenticate: auth.authenticateSession,
        cookie: { secure: env.NODE_ENV === "production" },
        allowedOrigins: env.CORS_ORIGINS,
      }
    : undefined;
  const authenticate = requireAuth({ authenticate: auth.authenticateAccessToken, session });
  const authorize = createPermissionGuard({ registry: permissions, roles: rolesService });

  const authRouter = createAuthRouter({
    auth,
    roles: rolesService,
    users: usersService,
    authenticate,
    registrationPolicy,
  });
  const sessionRouters = session
    ? [
        createSessionRouter({
          authenticate,
          cookie: session.cookie,
          allowedOrigins: session.allowedOrigins,
          auth,
        }),
      ]
    : [];

  const rolesRouter = createRolesRouter({
    roles: rolesService,
    authenticate,
    authorize,
  });
  const usersRouter = createUsersRouter({
    users: usersService,
    auth,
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
      ...sessionRouters,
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
    createSuperAdmin: (input: Parameters<typeof auth.createSuperAdmin>[0]) =>
      auth.createSuperAdmin(input),
    /** Con las credenciales del entorno, comprueba al arrancar que sirven (la cuenta de servicio la valida env). */
    checkIdentityCredentials: async () => {
      if (!env.FIREBASE_USE_DEFAULT_CREDENTIALS || overrides.identity) return;
      await checkDefaultCredentials({ projectId: env.FIREBASE_PROJECT_ID });
    },
    // start-stack:returns
  };
}
