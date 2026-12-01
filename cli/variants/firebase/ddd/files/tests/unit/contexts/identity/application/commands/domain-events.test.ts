import { beforeEach, describe, expect, it } from "vitest";
import { ChangeUserStatus } from "../../../../../../src/contexts/identity/application/commands/change-user-status.command.ts";
import { RegisterUser } from "../../../../../../src/contexts/identity/application/commands/register-user.command.ts";
import { RecordingEventBus } from "../../../../../helpers/event-fakes.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../../../../helpers/role-fakes.ts";

const NOW = new Date("2026-11-15T10:00:00Z");
const ADMIN = "99999999-9999-4999-8999-999999999999";
const identity = {
  uid: "uid-ana",
  email: "ana@example.com",
  emailVerified: true,
  provider: "password",
  name: null,
};
const profile = { firstName: "Ana", lastName: "Gómez" };
const input = { identity, profile };

/** Qué eventos de dominio publica cada comando al guardar sus agregados. */
describe("eventos de dominio que publican los comandos", () => {
  let events: RecordingEventBus;
  let users: InMemoryUserRepository;
  let register: RegisterUser;

  beforeEach(() => {
    events = new RecordingEventBus();
    users = new InMemoryUserRepository(events);
    register = new RegisterUser({ users });
  });

  it("RegisterUser publica user.registered una vez guardado el usuario", async () => {
    const user = await register.execute(input);

    expect(events.published).toMatchObject([
      { name: "user.registered", userId: user.publicId, email: "ana@example.com", locale: "es" },
    ]);
  });

  it("un registro rechazado no publica nada", async () => {
    await register.execute(input);
    events.published.length = 0;

    await expect(register.execute(input)).rejects.toMatchObject({ code: "EMAIL_ALREADY_EXISTS" });
    await expect(
      register.execute({ identity: { ...identity, email: "no-es-email" }, profile }),
    ).rejects.toMatchObject({
      code: "INVALID_EMAIL",
    });

    expect(events.published).toEqual([]);
  });

  it("ChangeUserStatus publica user.status_changed solo cuando el estado cambia", async () => {
    const user = await register.execute(input);
    const change = new ChangeUserStatus({
      users,
      roles: new InMemoryRoleRepository(users),
      now: () => NOW,
    });
    const by = { actorPublicId: ADMIN, userPublicId: user.publicId };
    events.published.length = 0;

    await change.execute({ ...by, status: "ACTIVE" });
    expect(events.published).toEqual([]);

    await change.execute({ ...by, status: "INACTIVE" });
    expect(events.published).toEqual([
      {
        name: "user.status_changed",
        occurredAt: NOW,
        userId: user.publicId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: "INACTIVE",
      },
    ]);
  });
});
