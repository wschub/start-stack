import type { EventHandler } from "../../../../shared/events/event-bus.ts";
import type { User } from "../../domain/aggregates/user.ts";
import type { UserStatusChanged } from "../../domain/events/user-events.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import type { IdentityProvider } from "../ports/identity-provider.ts";

/**
 * Refleja en el proveedor de identidad el estado local: una cuenta inactiva se deshabilita y se le revocan
 * los refresh tokens; una reactivada se habilita. Se ejecuta cuando el cambio ya está guardado (el bus
 * publica después de guardar) y un fallo se registra sin lanzar: mientras tanto, `requireAuth` ya rechaza a
 * los inactivos porque consulta la base.
 */
export function syncAccountStatus(deps: {
  users: UserRepository;
  identity: IdentityProvider;
  onError: (error: unknown, userPublicId: string) => void;
}): EventHandler<UserStatusChanged> {
  return async (event) => {
    try {
      const user = await deps.users.findByPublicId(event.userId);
      if (!user) return;
      if (event.status === "ACTIVE") {
        await deps.identity.setDisabled(user.firebaseUid, false);
        return;
      }
      await deps.identity.setDisabled(user.firebaseUid, true);
      await deps.identity.revokeSessions(user.firebaseUid);
    } catch (error) {
      deps.onError(error, event.userId);
    }
  };
}

/**
 * Para una cuenta que la base ya da por activa (no hay evento que reaccione): la habilita de nuevo. Un
 * fallo se registra sin lanzar.
 */
export function reenableAccount(deps: {
  identity: Pick<IdentityProvider, "setDisabled">;
  onError: (error: unknown, userPublicId: string) => void;
}): (user: User) => Promise<void> {
  return async (user) => {
    try {
      await deps.identity.setDisabled(user.firebaseUid, false);
    } catch (error) {
      deps.onError(error, user.publicId);
    }
  };
}
