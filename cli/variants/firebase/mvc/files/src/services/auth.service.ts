import { type Role, SUPER_ADMIN_ROLE } from "../data/models/role.ts";
import { User } from "../data/models/user.entity.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import { AppError } from "../lib/errors/app-error.ts";
import {
  type IdentityErrorReason,
  type IdentityProvider,
  IdentityProviderError,
  type VerifiedIdentity,
} from "../lib/identity/identity-provider.ts";
import { assertPasswordPolicy } from "./password-policy.ts";
import type { IdentitySync } from "./identity-sync.service.ts";
import { type PublicUser, toPublicUser } from "./public-user.ts";
import type { RegistrationPolicy } from "./registration-policy.ts";
import type { UserAccess } from "./roles.service.ts";

export interface AuthServiceDeps {
  users: UserRepository;
  roles: RoleRepository;
  /** Qué rol reciben las cuentas nuevas (ajuste `default_registration_role`). */
  registration: Pick<RegistrationPolicy, "assignDefaultRole">;
  identity: IdentityProvider;
  /** Copia los roles a la identidad externa, después de guardarlos. */
  sync: IdentitySync;
  /** Roles y permisos de un usuario (lo da el servicio de roles). */
  access: (userPublicId: string) => Promise<UserAccess>;
  /** Exige el correo verificado para registrarse. */
  requireEmailVerified?: boolean;
  /** Cuánto dura la cookie de sesión. */
  sessionTtlSeconds?: number;
  now?: () => Date;
}

/** Más tarde, un ID token robado ya no sirve para abrir una sesión de días. */
export const RECENT_SIGN_IN_MS = 5 * 60_000;

export interface NewSession {
  cookie: string;
  expiresAt: Date;
}

export interface RegisterInput {
  /** Identidad ya verificada: de ella salen el uid, el email y el proveedor. */
  identity: VerifiedIdentity;
  profile: {
    firstName: string;
    lastName: string;
    countryDefault?: string | null | undefined;
    mobilePhone?: string | null | undefined;
    locale?: string | undefined;
  };
}

export interface CreateUserAsAdminInput {
  /** Quién lo crea. */
  actorPublicId: string;
  email: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null | undefined;
  mobilePhone?: string | null | undefined;
  locale?: string | undefined;
  roleIds?: readonly string[] | undefined;
}

export interface CreateSuperAdminInput {
  email: string;
  /** Solo se usa si la cuenta no existe todavía en el proveedor de identidad. */
  password: string;
  firstName: string;
  lastName: string;
}

const TOKEN_CODES: Partial<Record<IdentityErrorReason, string>> = {
  "token-expired": "TOKEN_EXPIRED",
  "token-malformed": "MALFORMED_TOKEN",
  "token-invalid": "INVALID_TOKEN",
};

const SESSION_CODES: typeof TOKEN_CODES = { "token-expired": "SESSION_EXPIRED" };

/**
 * Lo que el proveedor rechaza es un 401. Cualquier otro fallo (red, credenciales, base de datos) sube tal cual y
 * responde 500: no es culpa de quien llama.
 */
function rejected(error: unknown, codes: typeof TOKEN_CODES, fallback: string): unknown {
  if (!(error instanceof IdentityProviderError)) return error;
  return new AppError("unauthenticated", { code: codes[error.reason] ?? fallback, cause: error });
}

/**
 * Identidad y arranque: quién es quien llama (el proveedor verifica el token; la base decide si existe y
 * está activo), el registro, el alta por un administrador y el primer superadministrador. Los permisos no
 * viajan en el token: se consultan en la base en cada petición.
 */
export function createAuthService(deps: AuthServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const sessionTtlSeconds = deps.sessionTtlSeconds ?? 432_000;

  async function verifyToken(token: string): Promise<VerifiedIdentity> {
    try {
      return await deps.identity.verifyIdToken(token);
    } catch (error) {
      throw rejected(error, TOKEN_CODES, "INVALID_TOKEN");
    }
  }

  /** El usuario local de una identidad ya verificada. Uno inactivo deja de entrar enseguida. */
  async function activeUser(uid: string): Promise<User> {
    const user = await deps.users.findByFirebaseUid(uid);
    if (!user) throw new AppError("unauthenticated", { code: "USER_NOT_REGISTERED" });
    if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
    return user;
  }

  async function assertRolesGrantable(actorIsSuperAdmin: boolean, roleIds: readonly string[]) {
    const requested = await Promise.all(roleIds.map((id) => deps.roles.findByPublicId(id)));
    if (requested.some((role) => role === null)) {
      throw new AppError("validation", { code: "UNKNOWN_ROLE", details: { field: "roleIds" } });
    }
    if (requested.some((role: Role | null) => role?.isSuperAdmin()) && !actorIsSuperAdmin) {
      throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
    }
  }

  async function createIdentity(input: { email: string; firstName: string; lastName: string }) {
    try {
      return await deps.identity.createUser({
        email: input.email.trim().toLowerCase(),
        displayName: `${input.firstName} ${input.lastName}`.trim(),
      });
    } catch (error) {
      if (error instanceof IdentityProviderError && error.reason === "email-already-exists") {
        throw new AppError("conflict", { code: "IDENTITY_EMAIL_ALREADY_EXISTS", cause: error });
      }
      throw error;
    }
  }

  return {
    verifyToken,

    /** Identifica a quien presenta un ID token. Lo usa el middleware de autenticación. */
    async authenticateAccessToken(token: string): Promise<PublicUser> {
      const identity = await verifyToken(token);
      return toPublicUser(await activeUser(identity.uid));
    },

    /** Lo mismo a partir de la cookie de sesión. */
    async authenticateSession(cookie: string): Promise<PublicUser> {
      try {
        const identity = await deps.identity.verifySessionCookie(cookie);
        return toPublicUser(await activeUser(identity.uid));
      } catch (error) {
        throw rejected(error, SESSION_CODES, "INVALID_SESSION");
      }
    },

    /**
     * Cambia el ID token de quien acaba de iniciar sesión por una cookie de sesión del proveedor. Exige un usuario
     * local activo: sin él, la cookie no serviría para nada.
     */
    async createSession(idToken: string): Promise<NewSession> {
      try {
        const signIn = await deps.identity.verifySignIn(idToken);
        const startedAt = now().getTime();
        if (startedAt - signIn.signedInAt.getTime() > RECENT_SIGN_IN_MS) {
          throw new AppError("unauthenticated", { code: "RECENT_SIGN_IN_REQUIRED" });
        }
        await activeUser(signIn.uid);
        return {
          cookie: await deps.identity.createSessionCookie(idToken, sessionTtlSeconds),
          expiresAt: new Date(startedAt + sessionTtlSeconds * 1000),
        };
      } catch (error) {
        throw rejected(error, TOKEN_CODES, "INVALID_TOKEN");
      }
    },

    /**
     * Cierra la sesión de una persona en todos sus dispositivos. Es lo único que anula una cookie robada antes de que
     * caduque: cerrar sesión en un navegador solo borra la suya.
     */
    async endAllSessions(userPublicId: string): Promise<void> {
      const user = await deps.users.findByPublicId(userPublicId);
      if (!user) throw new AppError("unauthenticated");
      await deps.identity.revokeSessions(user.firebaseUid);
    },

    /**
     * Crea el usuario local de una cuenta que ya existe en el proveedor. No asigna roles: quien se registra
     * empieza sin permisos y un administrador se los concede.
     */
    async register(input: RegisterInput): Promise<PublicUser> {
      const { identity, profile } = input;
      if (identity.email === null) {
        throw new AppError("validation", { code: "IDENTITY_WITHOUT_EMAIL" });
      }
      if (deps.requireEmailVerified && !identity.emailVerified) {
        throw new AppError("forbidden", { code: "EMAIL_NOT_VERIFIED" });
      }
      const user = User.create({
        email: identity.email,
        firebaseUid: identity.uid,
        authProvider: identity.provider,
        firstName: profile.firstName,
        lastName: profile.lastName,
        countryDefault: profile.countryDefault,
        mobilePhone: profile.mobilePhone,
        locale: profile.locale,
      });
      await deps.users.add(user);
      await deps.registration.assignDefaultRole(user.publicId);
      return toPublicUser(user);
    },

    /**
     * Alta por un administrador: crea la cuenta en el proveedor, guarda el usuario local, le asigna roles y
     * escribe sus claims. Si el guardado local falla (o la generación del enlace), la cuenta del proveedor se borra.
     * Devuelve un enlace para que la persona fije su contraseña solo si quien da el alta es superadministrador.
     */
    async createUserAsAdmin(
      input: CreateUserAsAdminInput,
    ): Promise<{ user: PublicUser; passwordResetLink?: string }> {
      const roleIds = [...new Set(input.roleIds ?? [])];
      const actor = await deps.access(input.actorPublicId);
      await assertRolesGrantable(actor.isSuperAdmin, roleIds);
      if (await deps.users.findByEmail(input.email)) {
        throw new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" });
      }

      const created = await createIdentity(input);
      let user: User;
      let passwordResetLink: string | undefined;
      try {
        user = User.create({
          email: input.email,
          firebaseUid: created.uid,
          authProvider: created.provider,
          firstName: input.firstName,
          lastName: input.lastName,
          countryDefault: input.countryDefault,
          mobilePhone: input.mobilePhone,
          locale: input.locale,
        });
        if (actor.isSuperAdmin) {
          passwordResetLink = await deps.identity.generatePasswordResetLink(user.email);
        }
        await deps.users.add(user);
      } catch (error) {
        await deps.identity.deleteUser(created.uid).catch(() => undefined);
        throw error;
      }

      // Desde aquí el usuario local existe: lo que falle ya no deshace el alta.
      if (roleIds.length > 0) await deps.roles.setUserRoles(user.publicId, roleIds);
      await deps.sync.syncUser(user.publicId);
      return {
        user: toPublicUser(user),
        ...(passwordResetLink === undefined ? {} : { passwordResetLink }),
      };
    },

    /**
     * Resuelve el arranque: sin un primer superadministrador nadie podría crear roles. Crea o enlaza por
     * email la cuenta de Firebase. No se expone por HTTP; se ejecuta con `npm run admin:create`.
     */
    async createSuperAdmin(
      input: CreateSuperAdminInput,
    ): Promise<{ user: PublicUser; created: boolean; linked: boolean }> {
      const role = await deps.roles.findByName(SUPER_ADMIN_ROLE);
      if (!role) throw new Error("The SUPER_ADMIN role does not exist: run the migrations first");

      const existing = await deps.users.findByEmail(input.email);
      if (existing && !existing.isActive()) {
        throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
      }

      let user = existing;
      let linked = false;
      if (!user) {
        // Validar antes de tocar el proveedor: nada se crea con datos que el usuario local rechazaría.
        User.create({
          email: input.email,
          firebaseUid: "pending",
          authProvider: "pending",
          firstName: input.firstName,
          lastName: input.lastName,
        });
        const found = await deps.identity.findByEmail(input.email);
        if (!found) assertPasswordPolicy(input.password);
        const identity =
          found ??
          (await deps.identity.createUser({
            email: input.email,
            password: input.password,
            displayName: `${input.firstName} ${input.lastName}`.trim(),
          }));
        try {
          user = User.create({
            email: input.email,
            firebaseUid: identity.uid,
            authProvider: identity.provider,
            firstName: input.firstName,
            lastName: input.lastName,
          });
          await deps.users.add(user);
          linked = found !== null;
        } catch (error) {
          // Solo se borra lo que se creó aquí: una cuenta que ya existía no es nuestra.
          if (!found) await deps.identity.deleteUser(identity.uid).catch(() => undefined);
          throw error;
        }
      }

      // Se conservan los roles que ya tuviera.
      const current = await deps.roles.findByUser(user.publicId);
      const roleIds = new Set([...current.map((item) => item.publicId), role.publicId]);
      await deps.roles.setUserRoles(user.publicId, [...roleIds]);
      await deps.sync.syncUser(user.publicId);
      return { user: toPublicUser(user), created: !existing, linked };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
