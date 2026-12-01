import { DEFAULT_AUTH_RATE_LIMITS, type AuthRateLimits } from "../../src/lib/http/rate-limits.ts";
import type { IdentityProvider } from "../../src/lib/identity/identity-provider.ts";
import { requireAuth } from "../../src/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/middlewares/require-permission.ts";
import { createAuthRouter } from "../../src/routes/auth.routes.ts";
import { createRolesRouter } from "../../src/routes/roles.routes.ts";
import { createUsersRouter } from "../../src/routes/users.routes.ts";
import { createAuthService } from "../../src/services/auth.service.ts";
import { createIdentitySync } from "../../src/services/identity-sync.service.ts";
import { createRolesService } from "../../src/services/roles.service.ts";
import { createUsersService } from "../../src/services/users.service.ts";
import { InMemoryUserRepository } from "./fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "./role-fakes.ts";
import { FakeIdentityProvider } from "./session-fakes.ts";

export interface WireOptions {
  users?: InMemoryUserRepository;
  roles?: InMemoryRoleRepository;
  identity?: IdentityProvider;
  publicRegistration?: boolean;
  requireEmailVerified?: boolean;
  rateLimits?: Partial<AuthRateLimits>;
}

/**
 * Cablea los servicios con repositorios y un proveedor de identidad en memoria, igual que composition.ts
 * con Prisma y Firebase. Las pruebas de aceptación montan los routers con esto; así el contrato HTTP se
 * prueba sin base de datos ni Firebase.
 */
export function wire(options: WireOptions = {}) {
  const users = options.users ?? new InMemoryUserRepository();
  const roles = options.roles ?? new InMemoryRoleRepository(users);
  const identity = options.identity ?? new FakeIdentityProvider();
  const registry = testRegistry();
  const syncErrors: unknown[] = [];
  const sync = createIdentitySync({
    users,
    roles,
    identity,
    onError: (error) => syncErrors.push(error),
  });

  const rolesService = createRolesService({ roles, users, registry, sync });
  const usersService = createUsersService({ users, roles: rolesService, accounts: sync });
  const auth = createAuthService({
    users,
    roles,
    identity,
    sync,
    access: rolesService.getUserAccess,
    requireEmailVerified: options.requireEmailVerified ?? false,
  });
  const authenticate = requireAuth({ authenticate: auth.authenticateAccessToken });
  const authorize = createPermissionGuard({ registry, roles: rolesService });
  const limits: AuthRateLimits = { ...DEFAULT_AUTH_RATE_LIMITS, ...options.rateLimits };

  return {
    users,
    roles,
    identity,
    registry,
    auth,
    rolesService,
    usersService,
    authenticate,
    authorize,
    syncErrors,
    rateLimits: limits,
    authRouter: () =>
      createAuthRouter({
        auth,
        roles: rolesService,
        users: usersService,
        authenticate,
        publicRegistration: options.publicRegistration ?? true,
        rateLimits: limits,
      }),
    rolesRouter: () => createRolesRouter({ roles: rolesService, authenticate, authorize }),
    usersRouter: () =>
      createUsersRouter({
        users: usersService,
        auth,
        authenticate,
        authorize,
        currentUserId: (res) => (res.locals["user"] as { publicId: string }).publicId,
      }),
  };
}
