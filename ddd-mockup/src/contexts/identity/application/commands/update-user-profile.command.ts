import { AppError } from "../../../../shared/errors/app-error.ts";
import type { ProfileChanges } from "../../domain/aggregates/user.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import { type PublicUser, toPublicUser } from "../dtos/public-user.ts";

export interface UpdateUserProfileInput {
  userPublicId: string;
  /** Solo cambian los campos presentes. El correo no se puede cambiar en la v1. */
  changes: ProfileChanges;
}

/** Edita el perfil de un usuario (el suyo o, con permiso, el de otro). No toca credenciales, correo ni estado. */
export class UpdateUserProfile {
  private readonly users: UserRepository;
  private readonly now: () => Date;

  constructor(deps: { users: UserRepository; now?: () => Date }) {
    this.users = deps.users;
    this.now = deps.now ?? (() => new Date());
  }

  async execute(input: UpdateUserProfileInput): Promise<PublicUser> {
    const user = await this.users.findByPublicId(input.userPublicId);
    if (!user) throw new AppError("not_found", { code: "USER_NOT_FOUND" });

    const updated = user.updateProfile(input.changes, this.now);
    await this.users.update(updated);
    return toPublicUser(updated);
  }
}
