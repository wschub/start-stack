import { beforeEach, describe, expect, it } from "vitest";
import { UpdateUserProfile } from "../../../../../../src/contexts/identity/application/commands/update-user-profile.command.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";

const NOW = new Date("2026-12-01T10:00:00Z");

describe("UpdateUserProfile", () => {
  let users: InMemoryUserRepository;
  let update: UpdateUserProfile;
  let ana: User;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    update = new UpdateUserProfile({ users, now: () => NOW });
    ana = User.create({
      email: "ana@example.com",
      firebaseUid: "uid-ana",
      authProvider: "password",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(ana);
  });

  it("guarda solo lo que cambia y devuelve los datos públicos", async () => {
    const result = await update.execute({
      userPublicId: ana.publicId,
      changes: { firstName: "Anita", mobilePhone: "+573001234567" },
    });

    expect(result).toMatchObject({
      publicId: ana.publicId,
      email: "ana@example.com",
      firstName: "Anita",
      lastName: "Gómez",
      mobilePhone: "+573001234567",
    });
    const stored = await users.findByPublicId(ana.publicId);
    expect(stored?.firstName).toBe("Anita");
    expect(stored?.updatedAt).toEqual(NOW);
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|hash/);
  });

  it("no cambia el estado ni el correo", async () => {
    await update.execute({ userPublicId: ana.publicId, changes: { lastName: "Pérez" } });

    const stored = await users.findByPublicId(ana.publicId);
    expect([stored?.email, stored?.status]).toEqual(["ana@example.com", "ACTIVE"]);
  });

  it("un valor inválido se rechaza con su código y no guarda nada", async () => {
    await expect(
      update.execute({ userPublicId: ana.publicId, changes: { mobilePhone: "123" } }),
    ).rejects.toMatchObject({ code: "INVALID_PHONE" });
    expect((await users.findByPublicId(ana.publicId))?.mobilePhone).toBeNull();
  });

  it("un usuario que no existe es 404 USER_NOT_FOUND", async () => {
    await expect(
      update.execute({
        userPublicId: "00000000-0000-4000-8000-00000000dead",
        changes: { firstName: "X" },
      }),
    ).rejects.toMatchObject({ kind: "not_found", code: "USER_NOT_FOUND" });
  });
});
