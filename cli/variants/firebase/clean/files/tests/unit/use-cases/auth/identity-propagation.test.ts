import { beforeEach, describe, expect, it } from "vitest";
import { ProtectSuperAdmins } from "../../../../src/use-cases/auth/protect-super-admins.use-case.ts";
import { AssignUserRoles } from "../../../../src/use-cases/auth/assign-user-roles.use-case.ts";
import { GetUserAccess } from "../../../../src/use-cases/auth/get-user-access.use-case.ts";
import { CreateRole } from "../../../../src/use-cases/auth/create-role.use-case.ts";
import { DeleteRole } from "../../../../src/use-cases/auth/delete-role.use-case.ts";
import { UpdateRole } from "../../../../src/use-cases/auth/update-role.use-case.ts";
import { SyncAccountStatus } from "../../../../src/use-cases/auth/sync-account-status.ts";
import { SyncRoleClaims } from "../../../../src/use-cases/auth/sync-role-claims.ts";
import { ChangeUserStatus } from "../../../../src/use-cases/users/change-user-status.use-case.ts";
import { User } from "../../../../src/entities/user.ts";
import { InMemoryUserRepository } from "../../../helpers/fakes.ts";
import {
  InMemoryRoleRepository,
  SUPER_ADMIN_ID,
  testRegistry,
} from "../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../helpers/session-fakes.ts";

describe("los cambios se confirman en la base y después se propagan a la identidad", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let errors: unknown[];
  let claims: SyncRoleClaims;
  let createRole: CreateRole;
  let updateRole: UpdateRole;
  let deleteRole: DeleteRole;
  let assign: AssignUserRoles;
  let changeStatus: ChangeUserStatus;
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
    roles = new InMemoryRoleRepository(users);
    identity = new FakeIdentityProvider();
    errors = [];
    const registry = testRegistry();
    const getUserAccess = new GetUserAccess({ roles, registry });
    claims = new SyncRoleClaims({ users, roles, identity, onError: (error) => errors.push(error) });
    createRole = new CreateRole({ roles, registry });
    updateRole = new UpdateRole({ roles, registry, claims });
    deleteRole = new DeleteRole({ roles, claims });
    assign = new AssignUserRoles({ users, roles, getUserAccess, claims });
    changeStatus = new ChangeUserStatus({
      users,
      guard: new ProtectSuperAdmins({ getUserAccess }),
      accounts: new SyncAccountStatus({ identity, onError: (error) => errors.push(error) }),
    });
    root = await newUser("root");
    ana = await newUser("ana");
    await roles.setUserRoles(root.publicId, [SUPER_ADMIN_ID]);
  });

  describe("asignar roles", () => {
    it("actualiza los claims del usuario con los nombres de sus roles", async () => {
      const soporte = await createRole.execute({ name: "Soporte" });

      await assign.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        roleIds: [soporte.publicId],
      });

      expect(identity.accounts.get("uid-ana")?.claims).toEqual({
        userId: ana.publicId,
        roles: ["Soporte"],
      });
    });

    it("un fallo del proveedor no deshace la asignación ni lanza", async () => {
      const soporte = await createRole.execute({ name: "Soporte" });
      identity.failNext.setRoleClaims = new Error("sin red");

      const access = await assign.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        roleIds: [soporte.publicId],
      });

      expect(access.roles.map((role) => role.name)).toEqual(["Soporte"]);
      expect(errors).toHaveLength(1);
    });
  });

  describe("gestionar roles", () => {
    it("renombrar un rol actualiza los claims de todos sus miembros", async () => {
      const soporte = await createRole.execute({ name: "Soporte" });
      await roles.setUserRoles(ana.publicId, [soporte.publicId]);

      await updateRole.execute({ publicId: soporte.publicId, changes: { name: "Atención" } });

      expect(identity.accounts.get("uid-ana")?.claims?.roles).toEqual(["Atención"]);
    });

    it("cambiar solo los permisos o la descripción no toca a nadie", async () => {
      const soporte = await createRole.execute({ name: "Soporte" });
      await roles.setUserRoles(ana.publicId, [soporte.publicId]);

      await updateRole.execute({
        publicId: soporte.publicId,
        changes: { description: "Primera línea", permissions: ["users:read"] },
      });

      expect(identity.accounts.get("uid-ana")?.claims).toBeUndefined();
    });

    it("borrar un rol quita su nombre de los claims de quienes lo tenían", async () => {
      const soporte = await createRole.execute({ name: "Soporte" });
      const ventas = await createRole.execute({ name: "Ventas" });
      await roles.setUserRoles(ana.publicId, [soporte.publicId, ventas.publicId]);

      await deleteRole.execute(soporte.publicId);

      expect(identity.accounts.get("uid-ana")?.claims?.roles).toEqual(["Ventas"]);
    });
  });

  describe("cambiar el estado", () => {
    it("desactivar deshabilita la cuenta y revoca sus sesiones", async () => {
      await changeStatus.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        status: "INACTIVE",
      });

      expect(identity.accounts.get("uid-ana")).toMatchObject({ disabled: true, revocations: 1 });
    });

    it("reactivar habilita la cuenta de nuevo", async () => {
      await changeStatus.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        status: "INACTIVE",
      });

      await changeStatus.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        status: "ACTIVE",
      });

      expect(identity.accounts.get("uid-ana")?.disabled).toBe(false);
    });

    it("si el proveedor falla el cambio queda guardado y el fallo se registra", async () => {
      identity.failNext.setDisabled = new Error("sin red");

      const result = await changeStatus.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        status: "INACTIVE",
      });

      expect(result.status).toBe("INACTIVE");
      expect((await users.findByPublicId(ana.publicId))?.status).toBe("INACTIVE");
      expect(errors).toHaveLength(1);
    });

    it("pedir el estado que ya tiene no revoca sesiones", async () => {
      await changeStatus.execute({
        actorPublicId: root.publicId,
        userPublicId: ana.publicId,
        status: "ACTIVE",
      });

      expect(identity.accounts.get("uid-ana")?.revocations).toBe(0);
    });
  });

  describe("reparar una cuenta activa en la base y deshabilitada en Firebase", () => {
    const activate = (actor: User, target: User) =>
      changeStatus.execute({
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
