import { beforeEach, describe, expect, it } from "vitest";
import { ChangeUserStatus } from "../../../../../../src/contexts/identity/application/commands/change-user-status.command.ts";
import { subscribeIdentityEventHandlers } from "../../../../../../src/contexts/identity/application/event-handlers/subscribe.ts";
import { syncAccountStatus } from "../../../../../../src/contexts/identity/application/event-handlers/sync-account-status.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import type { UserStatusChanged } from "../../../../../../src/contexts/identity/domain/events/user-events.ts";
import { InProcessEventBus } from "../../../../../../src/shared/events/event-bus.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID } from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

const NOW = new Date("2026-11-15T10:00:00Z");

describe("syncAccountStatus (reacciona a user.status_changed)", () => {
  let bus: InProcessEventBus;
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let errors: unknown[];
  let change: ChangeUserStatus;
  let root: User;
  let ana: User;

  const newUser = async (name: string) => {
    identity.addAccount(`uid-${name}`, `${name}@example.com`);
    const user = User.create({
      email: `${name}@example.com`,
      firebaseUid: `uid-${name}`,
      authProvider: "password",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(user);
    return user;
  };

  beforeEach(async () => {
    bus = new InProcessEventBus();
    users = new InMemoryUserRepository(bus);
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    errors = [];
    subscribeIdentityEventHandlers(bus, {
      users,
      identity,
      onError: (error) => errors.push(error),
    });
    change = new ChangeUserStatus({ users, roles, now: () => NOW });
    root = await newUser("root");
    ana = await newUser("ana");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);
  });

  it("desactivar deshabilita la cuenta y revoca sus sesiones; reactivar la habilita", async () => {
    const by = { actorPublicId: root.publicId, userPublicId: ana.publicId };

    await change.execute({ ...by, status: "INACTIVE" });
    expect(identity.accounts.get("uid-ana")).toMatchObject({ disabled: true, revocations: 1 });

    await change.execute({ ...by, status: "ACTIVE" });
    expect(identity.accounts.get("uid-ana")?.disabled).toBe(false);
  });

  it("pedir el estado que ya tiene no toca el proveedor", async () => {
    await change.execute({
      actorPublicId: root.publicId,
      userPublicId: ana.publicId,
      status: "ACTIVE",
    });

    expect(identity.accounts.get("uid-ana")?.revocations).toBe(0);
  });

  it("si el proveedor falla el cambio queda guardado y el fallo se registra, sin lanzar", async () => {
    identity.failNext.setDisabled = new Error("sin red");

    const result = await change.execute({
      actorPublicId: root.publicId,
      userPublicId: ana.publicId,
      status: "INACTIVE",
    });

    expect(result.status).toBe("INACTIVE");
    expect((await users.findByPublicId(ana.publicId))?.status).toBe("INACTIVE");
    expect(errors).toHaveLength(1);
  });

  it("un usuario que ya no existe no es un error", async () => {
    const handler = syncAccountStatus({ users, identity, onError: (error) => errors.push(error) });
    const event: UserStatusChanged = {
      name: "user.status_changed",
      occurredAt: NOW,
      userId: "00000000-0000-4000-8000-00000000dead",
      email: "x@example.com",
      firstName: "X",
      lastName: "Y",
      status: "INACTIVE",
    };

    await expect(handler(event)).resolves.toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("los registros no tocan al proveedor: solo reacciona al cambio de estado", async () => {
    expect(identity.accounts.get("uid-ana")).toMatchObject({ disabled: false, revocations: 0 });
  });
});
