import type { AccountStatusSync } from "../../../users/application/ports/account-status-sync.ts";
import type { User } from "../../../users/domain/entities/user.entity.ts";
import type { IdentityProvider } from "../ports/identity-provider.ts";

/**
 * Refleja en el proveedor de identidad el estado local: una cuenta inactiva se deshabilita y se le
 * revocan los refresh tokens; una reactivada se habilita. Un fallo se registra y no revierte nada:
 * mientras tanto, `requireAuth` ya rechaza a los inactivos porque consulta la base.
 */
export class SyncAccountStatus implements AccountStatusSync {
  private readonly identity: IdentityProvider;
  private readonly onError: (error: unknown, userPublicId: string) => void;

  constructor(deps: {
    identity: IdentityProvider;
    onError: (error: unknown, userPublicId: string) => void;
  }) {
    this.identity = deps.identity;
    this.onError = deps.onError;
  }

  async statusChanged(user: User): Promise<void> {
    try {
      if (user.isActive()) {
        await this.identity.setDisabled(user.firebaseUid, false);
        return;
      }
      await this.identity.setDisabled(user.firebaseUid, true);
      await this.identity.revokeSessions(user.firebaseUid);
    } catch (error) {
      this.onError(error, user.publicId);
    }
  }
}
