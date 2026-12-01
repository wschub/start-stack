import { beforeEach, describe, expect, it } from "vitest";
import { AssignUserRoles } from "../../../../../../src/contexts/identity/application/commands/assign-user-roles.command.ts";
import { GetUserAccess } from "../../../../../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { CreateRole } from "../../../../../../src/contexts/identity/application/commands/create-role.command.ts";
import { DeleteRole } from "../../../../../../src/contexts/identity/application/commands/delete-role.command.ts";
import { UpdateRole } from "../../../../../../src/contexts/identity/application/commands/update-role.command.ts";
import { SyncRoleClaims } from "../../../../../../src/contexts/identity/application/services/sync-role-claims.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";
import {
  InMemoryRoleRepository,
  SUPER_ADMIN_ID,
  testRegistry,
} from "../../../../../helpers/role-fakes.ts";
import { FakeIdentityProvider } from "../../../../../helpers/session-fakes.ts";

describe("los cambios de roles se confirman en la base y después se propagan a la identidad (claims)", () => {
  let users: InMemoryUserRepository;
  let roles: InMemoryRoleRepository;
  let identity: FakeIdentityProvider;
  let errors: unknown[];
  let claims: SyncRoleClaims;
  let createRole: CreateRole;
  let updateRole: UpdateRole;
  let deleteRole: DeleteRole;
  let assign: AssignUserRoles;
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
});
