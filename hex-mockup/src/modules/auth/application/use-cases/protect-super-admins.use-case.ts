import { AppError } from "../../../../shared/errors/app-error.ts";
import type { UserStatusGuard } from "../../../users/application/ports/user-status-guard.ts";
import type { GetUserAccess } from "./get-user-access.use-case.ts";

/**
 * Solo un superadministrador puede activar o desactivar a otro. Como además nadie puede
 * desactivarse a sí mismo, nadie deja fuera al último. Si dos se desactivan a la vez, lo impide `users.update`.
 */
export class ProtectSuperAdmins implements UserStatusGuard {
  private readonly getUserAccess: GetUserAccess;

  constructor(deps: { getUserAccess: GetUserAccess }) {
    this.getUserAccess = deps.getUserAccess;
  }

  async assertCanChangeStatus(actorPublicId: string, targetPublicId: string): Promise<void> {
    const target = await this.getUserAccess.execute(targetPublicId);
    if (!target.isSuperAdmin) return;

    const actor = await this.getUserAccess.execute(actorPublicId);
    if (!actor.isSuperAdmin) throw new AppError("forbidden", { code: "SUPER_ADMIN_REQUIRED" });
  }
}
