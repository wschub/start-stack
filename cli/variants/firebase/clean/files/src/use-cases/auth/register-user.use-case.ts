import type { UseCase } from "../use-case.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import { toPublicUser, type PublicUser } from "../users/public-user.ts";
import { User } from "../../entities/user.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import type { RegistrationPolicy } from "./ports/registration-policy.ts";
import type { VerifiedIdentity } from "./ports/identity-provider.ts";

export interface RegisterUserInput {
  /** Identidad ya verificada por el proveedor: de ella salen el uid, el email y el proveedor. */
  identity: VerifiedIdentity;
  profile: {
    firstName: string;
    lastName: string;
    countryDefault?: string | null | undefined;
    mobilePhone?: string | null | undefined;
    locale?: string | undefined;
  };
}

/**
 * Crea el usuario local de una cuenta que ya existe en el proveedor de identidad. No asigna roles:
 * quien se registra empieza sin permisos y un administrador se los concede.
 */
export class RegisterUser implements UseCase<RegisterUserInput, PublicUser> {
  private readonly users: UserRepository;
  private readonly policy: Pick<RegistrationPolicy, "assignDefaultRole">;
  private readonly requireEmailVerified: boolean;

  constructor(deps: {
    users: UserRepository;
    requireEmailVerified?: boolean;
    /** Qué rol reciben las cuentas nuevas (ajuste `default_registration_role`). */
    policy: Pick<RegistrationPolicy, "assignDefaultRole">;
  }) {
    this.users = deps.users;
    this.policy = deps.policy;
    this.requireEmailVerified = deps.requireEmailVerified ?? false;
  }

  async execute(input: RegisterUserInput): Promise<PublicUser> {
    const { identity, profile } = input;
    if (identity.email === null) {
      throw new AppError("validation", { code: "IDENTITY_WITHOUT_EMAIL" });
    }
    if (this.requireEmailVerified && !identity.emailVerified) {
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
    await this.users.add(user);
    await this.policy.assignDefaultRole(user.publicId);
    return toPublicUser(user);
  }
}
