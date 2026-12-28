import { AppError } from "../../../shared/errors/app-error.ts";
import type { User } from "../../users/domain/entities/user.entity.ts";
import type { UserRepository } from "../../users/domain/repositories/user.repository.ts";

/** El usuario local de una identidad ya verificada. Se busca en cada petición: uno inactivo deja de entrar enseguida. */
export async function findActiveUser(users: UserRepository, uid: string): Promise<User> {
  const user = await users.findByFirebaseUid(uid);
  if (!user) throw new AppError("unauthenticated", { code: "USER_NOT_REGISTERED" });
  if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
  return user;
}
