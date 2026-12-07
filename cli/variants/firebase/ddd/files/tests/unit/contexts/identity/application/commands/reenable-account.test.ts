import { beforeEach, describe, expect, it } from "vitest";
import { ChangeUserStatus } from "../../../../../../src/contexts/identity/application/commands/change-user-status.command.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import { InMemoryRoleRepository, SUPER_ADMIN_ID } from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

describe("cambiar el estado (con identidad externa)", () => {
  let users: InMemoryUserRepository;
  let identity: FakeIdentityProvider;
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
    users = new InMemoryUserRepository();
    const roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    change = new ChangeUserStatus({
      users,
      roles,
      reenableAccount: (user) => identity.setDisabled(user.firebaseUid, false),
    });
    root = await newUser("root");
    ana = await newUser("ana");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);
  });

  describe("reparar una cuenta activa en la base y deshabilitada en Firebase", () => {
    const activate = (actor: User, target: User) =>
      change.execute({
        actorPublicId: actor.publicId,
        userPublicId: target.publicId,
        status: "ACTIVE",
      });

    it("pedir ACTIVE la vuelve a habilitar, sin tocar el usuario local", async () => {
      await identity.setDisabled("uid-ana", true);

      await activate(root, ana);

      expect(identity.accounts.get("uid-ana")?.disabled).toBe(false);
      expect((await users.findByPublicId(ana.publicId))?.updatedAt).toEqual(ana.updatedAt);
    });

    it("nadie rehabilita su propia cuenta", async () => {
      await identity.setDisabled("uid-ana", true);

      await activate(ana, ana);

      expect(identity.accounts.get("uid-ana")?.disabled).toBe(true);
    });

    it("solo un superadministrador rehabilita a otro", async () => {
      await identity.setDisabled("uid-root", true);

      await expect(activate(ana, root)).rejects.toMatchObject({ code: "SUPER_ADMIN_REQUIRED" });
      expect(identity.accounts.get("uid-root")?.disabled).toBe(true);
    });
  });
});
