import type { InProcessEventBus } from "../../../../shared/events/event-bus.ts";
import type { UserStatusChanged } from "../../domain/events/user-events.ts";
import type { UserRepository } from "../../domain/repositories/user.repository.ts";
import type { IdentityProvider } from "../ports/identity-provider.ts";
import { syncAccountStatus } from "./sync-account-status.ts";

export interface IdentityEventHandlerDeps {
  users: UserRepository;
  identity: IdentityProvider;
  /** Qué hacer con un fallo del proveedor (normalmente, escribirlo en el log). */
  onError: (error: unknown, userPublicId: string) => void;
}

/**
 * Único lugar donde se ve qué reacciona a cada evento del contexto identity. Para reaccionar a
 * un evento nuevo (por ejemplo, un correo de bienvenida con `user.registered`), añade aquí una
 * línea: el agregado y los comandos no cambian.
 */
export function subscribeIdentityEventHandlers(
  bus: InProcessEventBus,
  deps: IdentityEventHandlerDeps,
): void {
  bus.subscribe<UserStatusChanged>("user.status_changed", syncAccountStatus(deps));
}
