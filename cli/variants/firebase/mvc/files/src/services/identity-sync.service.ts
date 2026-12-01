import type { User } from "../data/models/user.entity.ts";
import type { RoleRepository } from "../data/repositories/role.repository.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import type { IdentityProvider } from "../lib/identity/identity-provider.ts";

const DEFAULT_CONCURRENCY = 5;

export interface IdentitySyncDeps {
  users: UserRepository;
  roles: RoleRepository;
  identity: IdentityProvider;
  /** Qué hacer con un fallo (normalmente, escribirlo en el log). */
  onError: (error: unknown, userPublicId: string) => void;
  concurrency?: number;
}

/**
 * Refleja en el proveedor de identidad lo que cambia en la base: los roles como custom claims (solo una
 * pista para el front: la autoridad es la base de datos) y el estado de la cuenta. Se llama cuando el
 * cambio ya está confirmado; un fallo se registra y nunca lanza ni revierte nada.
 */
export function createIdentitySync(deps: IdentitySyncDeps) {
  const concurrency = Math.max(1, deps.concurrency ?? DEFAULT_CONCURRENCY);

  async function syncUser(userPublicId: string): Promise<void> {
    try {
      const user = await deps.users.findByPublicId(userPublicId);
      if (!user) return;
      const roles = await deps.roles.findByUser(user.publicId);
      await deps.identity.setRoleClaims(user.firebaseUid, {
        userId: user.publicId,
        roles: roles.map((role) => role.name),
      });
    } catch (error) {
      deps.onError(error, userPublicId);
    }
  }

  return {
    syncUser,

    /** Sincroniza a varios usuarios con concurrencia limitada; el fallo de uno no detiene a los demás. */
    async syncUsers(userPublicIds: readonly string[]): Promise<void> {
      const pending = [...userPublicIds];
      const worker = async (): Promise<void> => {
        for (let id = pending.shift(); id !== undefined; id = pending.shift()) await syncUser(id);
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
    },

    /**
     * Una cuenta inactiva se deshabilita y se le revocan los refresh tokens; una reactivada se habilita.
     * Mientras tanto, `requireAuth` ya rechaza a los inactivos porque consulta la base.
     */
    async statusChanged(user: User): Promise<void> {
      try {
        if (user.isActive()) {
          await deps.identity.setDisabled(user.firebaseUid, false);
          return;
        }
        await deps.identity.setDisabled(user.firebaseUid, true);
        await deps.identity.revokeSessions(user.firebaseUid);
      } catch (error) {
        deps.onError(error, user.publicId);
      }
    },
  };
}

export type IdentitySync = ReturnType<typeof createIdentitySync>;
