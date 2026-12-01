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
    // start-stack:permissions
  ]);
  const roles = new PrismaRoleRepository(prisma);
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
    registerUser: new RegisterUser({ users, hasher }),
    authenticateUser: new AuthenticateUser({ users, hasher }),
    issueSession,
    getUserAccess,
    accessTokens,
    users,
    updateUserProfile,
    changePassword: new ChangePassword({ users, hasher }),
    publicRegistration: env.PUBLIC_REGISTRATION,
    refreshCookie,
  });
  const sessionRouter = createSessionRouter({
    refreshSession: new RefreshSession({ tokens: refreshTokens, users, issueSession }),
    revokeSession: new RevokeSession({ tokens: refreshTokens }),
    refreshCookie,
    allowedOrigins: env.CORS_ORIGINS,
  });

  subscribeIdentityEventHandlers(events, {
    // Adaptador de desarrollo: escribe el enlace o el código en el log. Sustitúyelo por uno
    // que envíe correo antes de salir a producción (allí no revela nada).
    notifier:
      overrides.passwordResetNotifier ??
      new LogPasswordResetNotifier({
        logger,
        resetUrl: env.PASSWORD_RESET_URL,
        revealSecret: env.NODE_ENV !== "production",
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

  // start-stack:wiring

  const app = createApp({
    readinessProbes: [new PrismaReadinessProbe(prisma)],
    routers: [
      authRouter,
      sessionRouter,
      passwordRouter,
      rolesRouter,
      // start-stack:read-routes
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
    purgeExpiredTokens: new PurgeExpiredRefreshTokens({ tokens: refreshTokens }),
    createSuperAdmin: new CreateSuperAdmin({ users, roles, hasher }),
    purgeExpiredPasswordResets: new PurgeExpiredPasswordResets({ resets: passwordResets }),
    // start-stack:returns
  };
}
