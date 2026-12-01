import type { UseCase } from "../use-case.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import { type PublicUser, toPublicUser } from "../users/public-user.ts";
import { User } from "../../entities/user.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import { SUPER_ADMIN_ROLE } from "../../entities/role.ts";
import type { RoleRepository } from "./ports/role.repository.ts";
import { assertPasswordPolicy } from "../../entities/rules/password-policy.ts";
import type { IdentityProvider } from "./ports/identity-provider.ts";
import type { SyncRoleClaims } from "./sync-role-claims.ts";

export interface CreateSuperAdminInput {
  email: string;
  /** Solo se usa si la cuenta no existe todavía en el proveedor de identidad. */
  password: string;
  firstName: string;
  lastName: string;
}

export interface CreateSuperAdminResult {
  user: PublicUser;
  /** true si se creó el usuario local; false si ya existía y solo se le concedió el rol. */
  created: boolean;
  /** true si la cuenta ya existía en el proveedor y se enlazó por email en vez de crearla. */
  linked: boolean;
}

/**
 * Resuelve el arranque: sin un primer superadministrador nadie podría crear roles ni asignarlos.
 * No se expone por HTTP; se ejecuta desde la línea de comandos (`npm run admin:create`).
 */
export class CreateSuperAdmin implements UseCase<CreateSuperAdminInput, CreateSuperAdminResult> {
  private readonly users: UserRepository;
  private readonly roles: RoleRepository;
  private readonly identity: IdentityProvider;
  private readonly claims: SyncRoleClaims;

  constructor(deps: {
    users: UserRepository;
    roles: RoleRepository;
    identity: IdentityProvider;
    claims: SyncRoleClaims;
  }) {
    this.users = deps.users;
    this.roles = deps.roles;
    this.identity = deps.identity;
    this.claims = deps.claims;
  }

  async execute(input: CreateSuperAdminInput): Promise<CreateSuperAdminResult> {
    const role = await this.roles.findByName(SUPER_ADMIN_ROLE);
    if (!role) throw new Error("The SUPER_ADMIN role does not exist: run the migrations first");

    const existing = await this.users.findByEmail(input.email);
    if (existing && !existing.isActive()) {
      throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
    }
    const { user, linked } = existing
      ? { user: existing, linked: false }
      : await this.createUser(input);

    // Se conservan los roles que ya tuviera.
    const current = await this.roles.findByUser(user.publicId);
    const roleIds = new Set([...current.map((item) => item.publicId), role.publicId]);
    await this.roles.setUserRoles(user.publicId, [...roleIds]);
    await this.claims.syncUser(user.publicId);

    return { user: toPublicUser(user), created: !existing, linked };
  }

  private async createUser(input: CreateSuperAdminInput): Promise<{ user: User; linked: boolean }> {
    // Validar antes de tocar el proveedor: nada se crea con datos que el usuario local rechazaría.
    User.create({
      email: input.email,
      firebaseUid: "pending",
      authProvider: "pending",
      firstName: input.firstName,
      lastName: input.lastName,
    });
    const found = await this.identity.findByEmail(input.email);
    if (!found) assertPasswordPolicy(input.password);

    const identity =
      found ??
      (await this.identity.createUser({
        email: input.email,
        password: input.password,
        displayName: `${input.firstName} ${input.lastName}`.trim(),
      }));
    try {
      const user = User.create({
        email: input.email,
        firebaseUid: identity.uid,
        authProvider: identity.provider,
        firstName: input.firstName,
        lastName: input.lastName,
      });
      await this.users.add(user);
      return { user, linked: found !== null };
    } catch (error) {
      // Solo se borra lo que se creó aquí: una cuenta que ya existía no es nuestra.
      if (!found) await this.identity.deleteUser(identity.uid).catch(() => undefined);
      throw error;
    }
  }
}
