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
import { PermissionRegistry } from "./lib/permissions/permission.ts";
import { authenticatedUser } from "./lib/http/locals.ts";
import { createAuthRouter } from "./routes/auth.routes.ts";
import { createRolesRouter } from "./routes/roles.routes.ts";
import { createUsersRouter } from "./routes/users.routes.ts";
import { requireAuth } from "./middlewares/require-auth.ts";
import { createPermissionGuard } from "./middlewares/require-permission.ts";
import {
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
    // start-stack:permissions
  ]);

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
  });

  const authenticate = requireAuth({ authenticate: auth.authenticateAccessToken });
  const authorize = createPermissionGuard({ registry: permissions, roles: rolesService });

  const authRouter = createAuthRouter({
    auth,
    roles: rolesService,
    users: usersService,
    authenticate,
    publicRegistration: env.PUBLIC_REGISTRATION,
  });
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

  // start-stack:wiring

  const app = createApp({
    readinessProbes: [new PrismaReadinessProbe(prisma)],
    routers: [
      authRouter,
      rolesRouter,
      usersRouter,
      // start-stack:routers
    ],
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    logger,
  });

  return {
    app,
    logger,
    shutdown: () => prisma.$disconnect(),
    createSuperAdmin: (input: Parameters<typeof auth.createSuperAdmin>[0]) =>
      auth.createSuperAdmin(input),
    // start-stack:returns
  };
}
