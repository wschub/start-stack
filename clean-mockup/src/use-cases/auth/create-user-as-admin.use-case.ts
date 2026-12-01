import type { UseCase } from "../use-case.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import { type PublicUser, toPublicUser } from "../users/public-user.ts";
import { User } from "../../entities/user.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import type { Role } from "../../entities/role.ts";
import type { RoleRepository } from "./ports/role.repository.ts";
import { assertPasswordPolicy } from "../../entities/rules/password-policy.ts";
import type { PasswordHasher } from "./ports/password-hasher.ts";
import type { GetUserAccess } from "./get-user-access.use-case.ts";

export interface CreateUserAsAdminInput {
  /** Quién lo crea. */
  actorPublicId: string;
  email: string;
  /** Contraseña inicial: quien administra se la entrega a la persona por un canal seguro. */
  password: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null | undefined;
  mobilePhone?: string | null | undefined;
  locale?: string | undefined;
  roleIds?: readonly string[] | undefined;
}

/**
 * Alta de un usuario por un administrador (`POST /users`): con contraseña inicial y, si se piden, con roles.
 * Solo un superadministrador puede conceder el rol de superadministrador. Todo se valida antes de guardar.
 */
export class CreateUserAsAdmin implements UseCase<CreateUserAsAdminInput, PublicUser> {
  private readonly users: UserRepository;
  private readonly roles: RoleRepository;
  private readonly hasher: PasswordHasher;
  private readonly getUserAccess: GetUserAccess;

  constructor(deps: {
    users: UserRepository;
    roles: RoleRepository;
    hasher: PasswordHasher;
    getUserAccess: GetUserAccess;
  }) {
    this.users = deps.users;
    this.roles = deps.roles;
    this.hasher = deps.hasher;
    this.getUserAccess = deps.getUserAccess;
  }

  async execute(input: CreateUserAsAdminInput): Promise<PublicUser> {
    const roleIds = [...new Set(input.roleIds ?? [])];
    await this.assertRolesGrantable(input.actorPublicId, roleIds);
    assertPasswordPolicy(input.password);

    const user = User.create({
      email: input.email,
      passwordHash: await this.hasher.hash(input.password),
      firstName: input.firstName,
      lastName: input.lastName,
      countryDefault: input.countryDefault,
      mobilePhone: input.mobilePhone,
      locale: input.locale,
      // La contraseña la eligió quien da el alta y se entrega por otro canal: debe cambiarla al entrar.
      mustChangePassword: true,
    });
    await this.users.add(user);
    if (roleIds.length > 0) await this.roles.setUserRoles(user.publicId, roleIds);
    return toPublicUser(user);
  }

  private async assertRolesGrantable(actorPublicId: string, roleIds: readonly string[]) {
    const requested = await Promise.all(roleIds.map((id) => this.roles.findByPublicId(id)));
    if (requested.some((role) => role === null)) {
      throw new AppError("validation", { code: "UNKNOWN_ROLE", details: { field: "roleIds" } });
    }
    if (requested.some((role: Role | null) => role?.isSuperAdmin())) {
      const actor = await this.getUserAccess.execute(actorPublicId);
      if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
    }
  }
}
