import { beforeEach, describe, expect, it } from "vitest";
import { createUsersController } from "../../../../src/interface-adapters/controllers/users.controller.ts";
import type { ChangeUserStatusInput } from "../../../../src/use-cases/users/change-user-status.use-case.ts";
import type {
  CreateUserAsAdminInput,
  CreateUserAsAdminResult,
} from "../../../../src/use-cases/auth/create-user-as-admin.use-case.ts";
import type { ListQuery, Page } from "../../../../src/use-cases/pagination/pagination.ts";
import type { UserListEntry } from "../../../../src/use-cases/users/list-users.use-case.ts";
import type { UpdateUserProfileInput } from "../../../../src/use-cases/users/update-user-profile.use-case.ts";
import type { PublicUser } from "../../../../src/use-cases/users/public-user.ts";
import { ANA, httpRequest } from "../../../helpers/http-request.ts";
import { StubUseCase } from "../../../helpers/use-case-fakes.ts";

const TARGET = "22222222-2222-4222-8222-222222222222";
const ENTRY: UserListEntry = { ...ANA, roles: ["Soporte"] };
const PAGE: Page<UserListEntry> = {
  data: [ENTRY],
  meta: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
};

describe("controlador de usuarios", () => {
  let listUsers: StubUseCase<ListQuery, Page<UserListEntry>>;
  let updateUserProfile: StubUseCase<UpdateUserProfileInput, PublicUser>;
  let createUserAsAdmin: StubUseCase<CreateUserAsAdminInput, CreateUserAsAdminResult>;
  let getUser: StubUseCase<string, PublicUser>;
  let changeUserStatus: StubUseCase<ChangeUserStatusInput, PublicUser>;
  let controller: ReturnType<typeof createUsersController>;

  beforeEach(() => {
    listUsers = StubUseCase.returning(PAGE);
    getUser = StubUseCase.returning(ANA);
    changeUserStatus = StubUseCase.returning({ ...ANA, status: "INACTIVE" });
    updateUserProfile = StubUseCase.returning(ANA);
    createUserAsAdmin = StubUseCase.returning({ user: ANA });
    controller = createUsersController({
      listUsers,
      getUser,
      changeUserStatus,
      updateUserProfile,
      createUserAsAdmin,
    });
  });

  it("list convierte los parámetros de la URL (con corchetes) en una consulta validada", async () => {
    const response = await controller.list(
      httpRequest({
        query: {
          page: "2",
          pageSize: "5",
          q: "ana",
          sort: "createdAt:desc",
          "filter[status]": "ACTIVE",
          "filter[role]": "Soporte",
          "filter[createdAt][from]": "2026-01-01",
        },
      }),
    );

    expect(listUsers.calls).toEqual([
      {
        page: 2,
        pageSize: 5,
        q: "ana",
        sort: [{ field: "createdAt", direction: "desc" }],
        filters: {
          status: "ACTIVE",
          role: "Soporte",
          createdAt: { from: new Date("2026-01-01T00:00:00.000Z") },
        },
      },
    ]);
    expect(response).toEqual({ status: 200, body: PAGE });
  });

  it.each([
    { page: "dos" },
    { search: "ana" },
    { sort: "password:asc" },
    { "filter[status]": "BANEADO" },
  ])("list rechaza la consulta %j sin llamar al caso de uso", async (query) => {
    await expect(controller.list(httpRequest({ query }))).rejects.toMatchObject({
      kind: "validation",
    });
    expect(listUsers.calls).toEqual([]);
  });

  it("create pasa los datos validados y quién lo pide, y responde 201", async () => {
    const body = { email: "nuevo@example.com", firstName: "Nuevo", lastName: "Usuario" };

    const response = await controller.create(httpRequest({ user: ANA, body }));

    expect(createUserAsAdmin.calls).toEqual([{ ...body, actorPublicId: ANA.publicId }]);
    expect(response).toEqual({ status: 201, body: { user: ANA } });
    for (const extra of [
      { password: "una-clave-bastante-larga" },
      { firebaseUid: "x" },
      { status: "INACTIVE" },
    ]) {
      await expect(
        controller.create(httpRequest({ user: ANA, body: { ...body, ...extra } })),
      ).rejects.toMatchObject({ kind: "validation" });
    }
  });

  it("create devuelve el enlace de reseteo sin caché cuando el caso de uso lo entrega", async () => {
    const withLink = createUsersController({
      listUsers,
      getUser,
      changeUserStatus,
      updateUserProfile,
      createUserAsAdmin: StubUseCase.returning({
        user: ANA,
        passwordResetLink: "https://reset.test/x",
      }),
    });

    const response = await withLink.create(
      httpRequest({
        user: ANA,
        body: { email: "nuevo@example.com", firstName: "Nuevo", lastName: "Usuario" },
      }),
    );

    expect(response).toEqual({
      status: 201,
      body: { user: ANA, passwordResetLink: "https://reset.test/x" },
      headers: { "Cache-Control": "no-store" },
    });
  });

  it("update edita el perfil del usuario de la ruta; el correo, el estado y las credenciales se rechazan", async () => {
    const response = await controller.update(
      httpRequest({ params: { id: TARGET }, body: { firstName: "Anita" } }),
    );

    expect(updateUserProfile.calls).toEqual([
      { userPublicId: TARGET, changes: { firstName: "Anita" } },
    ]);
    expect(response).toEqual({ status: 200, body: { user: ANA } });
    for (const body of [
      { email: "x@example.com" },
      { status: "INACTIVE" },
      { password: "x" },
      {},
    ]) {
      await expect(
        controller.update(httpRequest({ params: { id: TARGET }, body })),
      ).rejects.toMatchObject({ kind: "validation" });
    }
  });

  it("get devuelve el usuario de la ruta", async () => {
    const response = await controller.get(httpRequest({ params: { id: TARGET } }));

    expect(getUser.calls).toEqual([TARGET]);
    expect(response).toEqual({ status: 200, body: { user: ANA } });
  });

  it("changeStatus indica quién hace el cambio, a quién y el estado nuevo", async () => {
    const response = await controller.changeStatus(
      httpRequest({ user: ANA, params: { id: TARGET }, body: { status: "INACTIVE" } }),
    );

    expect(changeUserStatus.calls).toEqual([
      { actorPublicId: ANA.publicId, userPublicId: TARGET, status: "INACTIVE" },
    ]);
    expect(response).toMatchObject({ status: 200, body: { user: { status: "INACTIVE" } } });
  });

  it("changeStatus rechaza un estado desconocido", async () => {
    const result = controller.changeStatus(
      httpRequest({ user: ANA, params: { id: TARGET }, body: { status: "BANNED" } }),
    );

    await expect(result).rejects.toMatchObject({ kind: "validation" });
    expect(changeUserStatus.calls).toEqual([]);
  });

  it("changeStatus exige un usuario identificado", async () => {
    const result = controller.changeStatus(
      httpRequest({ params: { id: TARGET }, body: { status: "INACTIVE" } }),
    );

    await expect(result).rejects.toMatchObject({ kind: "unauthenticated" });
  });
});
