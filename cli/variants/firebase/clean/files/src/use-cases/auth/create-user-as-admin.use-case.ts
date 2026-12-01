import type { UseCase } from "../use-case.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import { type PublicUser, toPublicUser } from "../users/public-user.ts";
import { User } from "../../entities/user.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import type { Role } from "../../entities/role.ts";
import type { RoleRepository } from "./ports/role.repository.ts";
import { type IdentityProvider, IdentityProviderError } from "./ports/identity-provider.ts";
import type { GetUserAccess } from "./get-user-access.use-case.ts";
import type { SyncRoleClaims } from "./sync-role-claims.ts";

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

export interface CreateUserAsAdminResult {
  user: PublicUser;
  /**
   * Enlace de Firebase para que la persona fije su contraseña. Se entrega solo a quien creó la
   * cuenta, hasta que exista el envío por correo.
   */
  passwordResetLink: string;
}

/**
 * Alta de un usuario por un administrador: crea la cuenta en el proveedor de identidad, guarda el
 * usuario local, le asigna roles y escribe sus claims. Si el guardado local falla, la cuenta del
 * proveedor se borra para no dejarla huérfana. Los claims se escriben al final: un fallo ahí se
 * registra y no revierte nada.
 */
export class CreateUserAsAdmin implements UseCase<CreateUserAsAdminInput, CreateUserAsAdminResult> {
  private readonly users: UserRepository;
  private readonly roles: RoleRepository;
  private readonly identity: IdentityProvider;
  private readonly getUserAccess: GetUserAccess;
  private readonly claims: SyncRoleClaims;

  constructor(deps: {
    users: UserRepository;
    roles: RoleRepository;
    identity: IdentityProvider;
    getUserAccess: GetUserAccess;
    claims: SyncRoleClaims;
  }) {
    this.users = deps.users;
    this.roles = deps.roles;
    this.identity = deps.identity;
    this.getUserAccess = deps.getUserAccess;
    this.claims = deps.claims;
  }

  async execute(input: CreateUserAsAdminInput): Promise<CreateUserAsAdminResult> {
    const roleIds = [...new Set(input.roleIds ?? [])];
    await this.assertRolesGrantable(input.actorPublicId, roleIds);
    if (await this.users.findByEmail(input.email)) {
      throw new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" });
    }

    const created = await this.createIdentity(input);
    let user: User;
    let passwordResetLink: string;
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
      passwordResetLink = await this.identity.generatePasswordResetLink(user.email);
      await this.users.add(user);
    } catch (error) {
      await this.identity.deleteUser(created.uid).catch(() => undefined);
      throw error;
    }

    // Desde aquí el usuario local existe: lo que falle ya no deshace el alta.
    if (roleIds.length > 0) await this.roles.setUserRoles(user.publicId, roleIds);
    await this.claims.syncUser(user.publicId);
    return { user: toPublicUser(user), passwordResetLink };
  }

  private async createIdentity(input: CreateUserAsAdminInput) {
    try {
      return await this.identity.createUser({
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

  private async assertRolesGrantable(actorPublicId: string, roleIds: readonly string[]) {
    const requested = await Promise.all(roleIds.map((id) => this.roles.findByPublicId(id)));
    if (requested.some((role) => role === null)) {
      throw new AppError("validation", { code: "UNKNOWN_ROLE", details: { field: "roleIds" } });
    }
    const grantsSuperAdmin = requested.some((role: Role | null) => role?.isSuperAdmin());
    if (grantsSuperAdmin) {
      const actor = await this.getUserAccess.execute(actorPublicId);
      if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
    }
  }
}
