import type { AccessTokenService } from "../../src/lib/security/access-token-service.ts";
import { DEFAULT_AUTH_RATE_LIMITS, type AuthRateLimits } from "../../src/lib/http/rate-limits.ts";
import { requireAuth } from "../../src/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/middlewares/require-permission.ts";
import { createAuthRouter } from "../../src/routes/auth.routes.ts";
import { createPasswordRouter, type PasswordRateLimits } from "../../src/routes/password.routes.ts";
import { createRolesRouter } from "../../src/routes/roles.routes.ts";
import { createSessionRouter } from "../../src/routes/session.routes.ts";
import { createUsersRouter } from "../../src/routes/users.routes.ts";
import { createAuthService } from "../../src/services/auth.service.ts";
import { createPasswordService } from "../../src/services/password.service.ts";
import { createRolesService } from "../../src/services/roles.service.ts";
import { createUsersService } from "../../src/services/users.service.ts";
import { createSettingsRouter } from "../../src/routes/settings.routes.ts";
import { FakePasswordHasher, InMemoryUserRepository } from "./fakes.ts";
import {
  RecordingPasswordResetNotifier,
  InMemoryPasswordResetRepository,
} from "./password-reset-fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "./role-fakes.ts";
import { testSettings } from "./settings-fakes.ts";
import { FakeAccessTokenService, InMemoryRefreshTokenRepository } from "./session-fakes.ts";

export const REFRESH_TTL = 7 * 24 * 3600;
export const ORIGIN = "https://app.example.com";

export interface WireOptions {
  users?: InMemoryUserRepository;
  roles?: InMemoryRoleRepository;
  accessTokens?: AccessTokenService;
  publicRegistration?: boolean;
  /** Con `"unset"` el ajuste `public_registration` no tiene valor inicial en `.env` (queda cerrado). */
  registrationEnv?: "unset";
  secure?: boolean;
  allowedOrigins?: readonly string[];
  rateLimits?: Partial<AuthRateLimits>;
  passwordRateLimits?: Partial<PasswordRateLimits>;
  /** Reloj del servicio de autenticación (sesiones y cambio de contraseña). */
  now?: () => Date;
}

/**
 * Cablea los servicios con repositorios en memoria, igual que composition.ts con Prisma. Las pruebas de
 * aceptación montan los routers con esto; así el contrato HTTP se prueba sin base de datos.
 */
export function wire(options: WireOptions = {}) {
  const users = options.users ?? new InMemoryUserRepository();
  const roles = options.roles ?? new InMemoryRoleRepository(users);
  const tokens = new InMemoryRefreshTokenRepository();
  const resets = new InMemoryPasswordResetRepository();
  const notifier = new RecordingPasswordResetNotifier();
  const hasher = new FakePasswordHasher();
  const accessTokens = options.accessTokens ?? new FakeAccessTokenService();
  const registry = testRegistry();
  // Ajustes con repositorio en memoria: `publicRegistration` es el valor inicial (`.env`) del ajuste `public_registration`.
  const settings = testSettings({
    roles,
    users,
    ...(options.registrationEnv === "unset" ? {} : { env: options.publicRegistration ?? true }),
  });
  const refreshCookie = { secure: options.secure ?? false, sameSite: "strict" } as const;

  const rolesService = createRolesService({ roles, users, registry });
  const usersService = createUsersService({
    users,
    roles: rolesService,
    roleRepository: roles,
    hasher,
  });
  const auth = createAuthService({
    users,
    roles,
    refreshTokens: tokens,
    hasher,
    accessTokens,
    refreshTtlSeconds: REFRESH_TTL,
    registration: settings.policy,
    ...(options.now ? { now: options.now } : {}),
  });
  const password = createPasswordService({
    users,
    resets,
    refreshTokens: tokens,
    hasher,
    notifier,
    linkTtlSeconds: 1800,
    codeTtlSeconds: 600,
  });
  const authenticate = requireAuth({ authenticate: auth.authenticateAccessToken });
  const authorize = createPermissionGuard({ registry, roles: rolesService });

  const limits: AuthRateLimits = { ...DEFAULT_AUTH_RATE_LIMITS, ...options.rateLimits };

  return {
    users,
    roles,
    tokens,
    resets,
    notifier,
    hasher,
    accessTokens,
    registry,
    settings,
    auth,
    password,
    rolesService,
    usersService,
    authenticate,
    authorize,
    rateLimits: limits,
    authRouter: () =>
      createAuthRouter({
        auth,
        roles: rolesService,
        users: usersService,
        registrationPolicy: settings.policy,
        refreshCookie,
        rateLimits: limits,
      }),
    sessionRouter: () =>
      createSessionRouter({
        auth,
        refreshCookie,
        allowedOrigins: options.allowedOrigins ?? [ORIGIN],
        refreshRateLimit: limits.refresh,
      }),
    passwordRouter: () =>
      createPasswordRouter({ password, rateLimits: options.passwordRateLimits }),
    rolesRouter: () => createRolesRouter({ roles: rolesService, authenticate, authorize }),
    settingsRouter: () =>
      createSettingsRouter({ settings: settings.service, authenticate, authorize }),
    usersRouter: () =>
      createUsersRouter({
        users: usersService,
        authenticate,
        authorize,
        currentUserId: (res) => (res.locals["user"] as { publicId: string }).publicId,
      }),
  };
}
