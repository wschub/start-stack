import { beforeEach, describe, expect, it } from "vitest";
import { ChangeUserStatus } from "../../../../../../src/contexts/identity/application/commands/change-user-status.command.ts";
import { UpdateUserProfile } from "../../../../../../src/contexts/identity/application/commands/update-user-profile.command.ts";
import { RegisterUser } from "../../../../../../src/contexts/identity/application/commands/register-user.command.ts";
import { RecordingEventBus } from "../../../../../helpers/event-fakes.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository } from "../../../../../helpers/role-fakes.ts";
import { registrationPolicy } from "../../../../../helpers/settings-fakes.ts";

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
    register = new RegisterUser({ users, policy: registrationPolicy(true).policy });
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

  it("UpdateUserProfile publica user.profile_updated con el estado completo, y nada si el usuario no existe", async () => {
    const user = await register.execute(input);
    const update = new UpdateUserProfile({ users, now: () => NOW });
    events.published.length = 0;

    await expect(
      update.execute({
        userPublicId: "00000000-0000-4000-8000-00000000dead",
        changes: { firstName: "X" },
      }),
    ).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
    expect(events.published).toEqual([]);

    await update.execute({ userPublicId: user.publicId, changes: { firstName: "Anita" } });
    expect(events.published).toEqual([
      {
        name: "user.profile_updated",
        occurredAt: NOW,
        userId: user.publicId,
        email: "ana@example.com",
        firstName: "Anita",
        lastName: "Gómez",
        status: "ACTIVE",
      },
    ]);
  });
});
