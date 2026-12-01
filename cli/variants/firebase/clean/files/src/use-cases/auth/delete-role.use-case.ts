import type { UseCase } from "../use-case.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import type { RoleRepository } from "./ports/role.repository.ts";
import type { SyncRoleClaims } from "./sync-role-claims.ts";

/** Borra un rol y lo retira de quienes lo tenían. Los roles de sistema no se borran. */
export class DeleteRole implements UseCase<string, void> {
  private readonly roles: RoleRepository;
  private readonly claims: SyncRoleClaims | undefined;

  constructor(deps: {
    roles: RoleRepository;
    /** Quita el nombre del rol de los claims de quienes lo tenían. */
    claims?: SyncRoleClaims;
  }) {
    this.roles = deps.roles;
    this.claims = deps.claims;
  }

  async execute(publicId: string): Promise<void> {
    const role = await this.roles.findByPublicId(publicId);
    if (!role) throw new AppError("not_found", { code: "ROLE_NOT_FOUND" });
    role.assertEditable();
    const members = await this.roles.findUserIdsByRole(role.publicId);
    await this.roles.remove(role.publicId);
    await this.claims?.syncUsers(members);
  }
}
