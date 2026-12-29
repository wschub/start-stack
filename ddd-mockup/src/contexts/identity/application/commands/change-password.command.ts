import { AppError } from "../../../../shared/errors/app-error.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import { assertPasswordPolicy } from "../../domain/services/password-policy.ts";
import type { PasswordHasher } from "../ports/password-hasher.ts";
import type { User } from "../../domain/aggregates/user.ts";

export interface ChangePasswordInput {
  userPublicId: string;
  currentPassword: string;
  newPassword: string;
}

export interface ChangePasswordDeps {
  users: UserRepository;
  hasher: PasswordHasher;
  now?: () => Date;
}

/** Un error de validación asignable a un campo del formulario (`errors[{ field, code }]`). */
function fieldError(field: string, code: string): AppError {
  return new AppError("validation", { code, details: { issues: [{ field, code }] } });
}

/**
 * La propia persona cambia su contraseña (`POST /auth/password/change`): hace falta la actual, la nueva
 * cumple la política y es distinta. Cerrar las demás sesiones no es tarea de este comando:
 * `User.changePassword` anota el evento `user.password_changed` y su manejador revoca los refresh tokens.
 * Quien llama emite después una sesión nueva para este dispositivo. Quita la marca «debe cambiar la contraseña».
 */
export class ChangePassword {
  private readonly users: UserRepository;
  private readonly hasher: PasswordHasher;
  private readonly now: () => Date;

  constructor(deps: ChangePasswordDeps) {
    this.users = deps.users;
    this.hasher = deps.hasher;
    this.now = deps.now ?? (() => new Date());
  }

  async execute(input: ChangePasswordInput): Promise<User> {
    const user = await this.users.findByPublicId(input.userPublicId);
    if (!user) throw new AppError("unauthenticated", { code: "INVALID_TOKEN" });

    // La política antes de gastar tiempo en el hash: una contraseña inválida no necesita más.
    assertPasswordPolicy(input.newPassword);
    if (!(await this.hasher.verify(user.passwordHash, input.currentPassword))) {
      throw fieldError("currentPassword", "INVALID_CURRENT_PASSWORD");
    }
    if (await this.hasher.verify(user.passwordHash, input.newPassword)) {
      throw fieldError("newPassword", "SAME_PASSWORD");
    }

    const now = this.now();
    const changed = user.changePassword(await this.hasher.hash(input.newPassword), () => now);
    // Si otra persona la ha cambiado desde que se comprobó, este cambio no vale.
    await this.users.update(changed, user.passwordHash);
    return changed;
  }
}
