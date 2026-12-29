import { randomBytes, randomUUID } from "node:crypto";
import { type Role, SUPER_ADMIN_ROLE } from "../data/models/role.ts";
import { User, User as UserModel } from "../data/models/user.entity.ts";
import type { RefreshTokenRepository } from "../data/repositories/refresh-token.repository.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import { AppError } from "../lib/errors/app-error.ts";
import type { AccessTokenService } from "../lib/security/access-token-service.ts";
import type { PasswordHasher } from "../lib/security/password-hasher.ts";
import { hashRefreshToken } from "../lib/security/refresh-token-hash.ts";
import { type PublicUser, toPublicUser } from "./public-user.ts";
import type { RegistrationPolicy } from "./registration-policy.ts";
import { assertPasswordPolicy } from "./password-policy.ts";
import type { RefreshToken } from "../data/models/refresh-token.ts";

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface AuthServiceDeps {
  users: UserRepository;
  roles: RoleRepository;
  refreshTokens: RefreshTokenRepository;
  hasher: PasswordHasher;
  accessTokens: AccessTokenService;
  refreshTtlSeconds: number;
  /** Qué rol reciben las cuentas nuevas (ajuste `default_registration_role`). */
  registration: Pick<RegistrationPolicy, "assignDefaultRole">;
  /** Retención de los tokens expirados antes de borrarlos. */
  refreshRetentionSeconds?: number;
  now?: () => Date;
}

export interface RegisterInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null;
  mobilePhone?: string | null;
  locale?: string;
}

export interface CreateSuperAdminInput {
  email: string;
  /** Solo se usa si la cuenta no existe todavía. */
  password: string;
  firstName: string;
  lastName: string;
}

const invalidToken = () => new AppError("unauthenticated", { code: "INVALID_REFRESH_TOKEN" });
const reusedToken = () => new AppError("unauthenticated", { code: "REFRESH_TOKEN_REUSED" });
const DEFAULT_RETENTION_SECONDS = 24 * 3600;

/** Un error de validación asignable a un campo del formulario (`errors[{ field, code }]`). */
function fieldError(field: string, code: string): AppError {
  return new AppError("validation", { code, details: { issues: [{ field, code }] } });
}

/**
 * Autenticación y sesiones: registro, login, tokens de acceso y refresco, cierre de sesión y el
 * arranque del superadministrador. Las reglas de la contraseña y de las sesiones viven aquí; los
 * controladores solo traducen HTTP.
 */
export function createAuthService(deps: AuthServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const retention = deps.refreshRetentionSeconds ?? DEFAULT_RETENTION_SECONDS;
  let dummy: Promise<string> | undefined;
  /** Hash falso para verificar cuando la cuenta no existe (ver `authenticate`). */
  const dummyHash = (): Promise<string> => {
    dummy ??= deps.hasher.hash(randomUUID());
    return dummy;
  };

  function newToken(userPublicId: string, familyId: string) {
    const createdAt = now();
    const refreshToken = randomBytes(32).toString("base64url");
    const token: RefreshToken = {
      tokenHash: hashRefreshToken(refreshToken),
      familyId,
      userPublicId,
      expiresAt: new Date(createdAt.getTime() + deps.refreshTtlSeconds * 1000),
      usedAt: null,
      revokedAt: null,
      createdAt,
    };
    return { refreshToken, token };
  }

  async function withAccessToken(
    refreshToken: string,
    token: RefreshToken,
  ): Promise<SessionTokens> {
    const access = await deps.accessTokens.issue(token.userPublicId);
    return {
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresInSeconds,
      refreshToken,
      refreshTokenExpiresAt: token.expiresAt,
    };
  }

  /**
   * Abre una sesión para quien acaba de demostrar su contraseña: un refresh token (guardado solo como hash) y un token de
   * acceso. `passwordHash` es la que se comprobó: si ha cambiado mientras tanto, la sesión no se abre.
   */
  async function issueSession(user: {
    publicId: string;
    passwordHash: string;
  }): Promise<SessionTokens> {
    const { refreshToken, token } = newToken(user.publicId, randomUUID());
    if (!(await deps.refreshTokens.open(token, user.passwordHash))) {
      throw new AppError("unauthenticated", { code: "INVALID_CREDENTIALS" });
    }
    return withAccessToken(refreshToken, token);
  }

  return {
    issueSession,

    async register(input: RegisterInput): Promise<PublicUser> {
      assertPasswordPolicy(input.password);
      const user = UserModel.create({
        email: input.email,
        passwordHash: await deps.hasher.hash(input.password),
        firstName: input.firstName,
        lastName: input.lastName,
        countryDefault: input.countryDefault,
        mobilePhone: input.mobilePhone,
        locale: input.locale,
      });
      await deps.users.add(user);
      await deps.registration.assignDefaultRole(user.publicId);
      return toPublicUser(user);
    },

    /**
     * Comprueba correo y contraseña. Si el usuario no existe se verifica igualmente un hash falso,
     * para que el tiempo de respuesta no revele qué correos están registrados.
     */
    async authenticate(email: string, password: string): Promise<User> {
      const user = await deps.users.findByEmail(email);
      const hash = user ? user.passwordHash : await dummyHash();
      const matches = await deps.hasher.verify(hash, password);
      if (!user || !matches) throw new AppError("unauthenticated", { code: "INVALID_CREDENTIALS" });
      if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
      return user;
    },

    /** Identifica a quien presenta un token de acceso. Lo usa el middleware de autenticación. */
    async authenticateAccessToken(token: string): Promise<PublicUser> {
      const { subject, issuedAt } = await deps.accessTokens.verify(token);
      const user = await deps.users.findByPublicId(subject);
      if (!user) throw new AppError("unauthenticated", { code: "INVALID_TOKEN" });
      if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
      // Un cambio de contraseña invalida los access tokens anteriores. Se compara en segundos para que la sesión
      // emitida en el propio cambio no se rechace a sí misma.
      if (
        user.passwordChangedAt &&
        issuedAt < Math.floor(user.passwordChangedAt.getTime() / 1000)
      ) {
        throw new AppError("unauthenticated", { code: "PASSWORD_CHANGED" });
      }
      return toPublicUser(user);
    },

    /**
     * La propia persona cambia su contraseña (`POST /auth/password/change`): hace falta la actual, la nueva cumple
     * la política y es distinta. Cierra todas las sesiones (los refresh tokens); quien llama emite después una sesión
     * nueva para este dispositivo. Quita la marca «debe cambiar la contraseña».
     */
    async changePassword(input: {
      userPublicId: string;
      currentPassword: string;
      newPassword: string;
    }): Promise<User> {
      const user = await deps.users.findByPublicId(input.userPublicId);
      if (!user) throw new AppError("unauthenticated", { code: "INVALID_TOKEN" });

      // La política antes de gastar tiempo en el hash: una contraseña inválida no necesita más.
      assertPasswordPolicy(input.newPassword);
      if (!(await deps.hasher.verify(user.passwordHash, input.currentPassword))) {
        throw fieldError("currentPassword", "INVALID_CURRENT_PASSWORD");
      }
      if (await deps.hasher.verify(user.passwordHash, input.newPassword)) {
        throw fieldError("newPassword", "SAME_PASSWORD");
      }

      const at = now();
      const changed = user.changePassword(await deps.hasher.hash(input.newPassword), () => at);
      // Si otra persona la ha cambiado desde que se comprobó, este cambio no vale.
      await deps.users.update(changed, user.passwordHash);
      await deps.refreshTokens.revokeAllForUser(user.publicId, at);
      return changed;
    },

    /**
     * Rota el refresh token. Reutilizar uno ya usado revoca toda su familia (señal de robo).
     */
    async refreshSession(refreshToken: string): Promise<SessionTokens> {
      const at = now();
      const stored = await deps.refreshTokens.findByHash(hashRefreshToken(refreshToken));
      if (!stored || stored.revokedAt) throw invalidToken();

      if (stored.usedAt) {
        await deps.refreshTokens.revokeFamily(stored.familyId, at);
        throw reusedToken();
      }
      if (stored.expiresAt.getTime() <= at.getTime()) throw invalidToken();

      const user = await deps.users.findByPublicId(stored.userPublicId);
      if (!user) {
        await deps.refreshTokens.revokeFamily(stored.familyId, at);
        throw invalidToken();
      }
      if (!user.isActive()) {
        await deps.refreshTokens.revokeFamily(stored.familyId, at);
        throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
      }

      const next = newToken(user.publicId, stored.familyId);
      const renewed = await deps.refreshTokens.rotate(stored.tokenHash, next.token, at);
      if (!renewed) {
        await deps.refreshTokens.revokeFamily(stored.familyId, at);
        throw reusedToken();
      }
      return withAccessToken(next.refreshToken, next.token);
    },

    /** Idempotente: cerrar una sesión que no existe no es un error ni revela nada. */
    async revokeSession(refreshToken: string): Promise<void> {
      const stored = await deps.refreshTokens.findByHash(hashRefreshToken(refreshToken));
      if (stored) await deps.refreshTokens.revokeFamily(stored.familyId, now());
    },

    /** Borra los tokens expirados hace más que la retención. Los usados o revocados se conservan. */
    async purgeExpiredRefreshTokens(): Promise<number> {
      return deps.refreshTokens.deleteExpired(new Date(now().getTime() - retention * 1000));
    },

    /**
     * Resuelve el arranque: sin un primer superadministrador nadie podría crear roles. No se expone
     * por HTTP; se ejecuta desde la línea de comandos (`npm run admin:create`).
     */
    async createSuperAdmin(
      input: CreateSuperAdminInput,
    ): Promise<{ user: PublicUser; created: boolean }> {
      const role = await deps.roles.findByName(SUPER_ADMIN_ROLE);
      if (!role) throw new Error("The SUPER_ADMIN role does not exist: run the migrations first");

      const existing = await deps.users.findByEmail(input.email);
      if (existing && !existing.isActive())
        throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });

      let user = existing;
      if (!user) {
        assertPasswordPolicy(input.password);
        user = UserModel.create({
          email: input.email,
          passwordHash: await deps.hasher.hash(input.password),
          firstName: input.firstName,
          lastName: input.lastName,
        });
        await deps.users.add(user);
      }

      // Se conservan los roles que ya tuviera; la contraseña de una cuenta existente no se toca.
      const current = await deps.roles.findByUser(user.publicId);
      const roleIds = new Set([...current.map((item: Role) => item.publicId), role.publicId]);
      await deps.roles.setUserRoles(user.publicId, [...roleIds]);
      return { user: toPublicUser(user), created: !existing };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
