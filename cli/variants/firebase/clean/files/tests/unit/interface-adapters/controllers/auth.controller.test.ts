import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../../../../src/entities/errors/app-error.ts";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../../src/interface-adapters/controllers/auth.controller.ts";
import type {
  CreateUserAsAdminInput,
  CreateUserAsAdminResult,
} from "../../../../src/use-cases/auth/create-user-as-admin.use-case.ts";
import type { UserAccess } from "../../../../src/use-cases/auth/get-user-access.use-case.ts";
import type { VerifiedIdentity } from "../../../../src/use-cases/auth/ports/identity-provider.ts";
import type { RegisterUserInput } from "../../../../src/use-cases/auth/register-user.use-case.ts";
import type { PublicUser } from "../../../../src/use-cases/users/public-user.ts";
import { ANA, httpRequest } from "../../../helpers/http-request.ts";
import { StubUseCase } from "../../../helpers/use-case-fakes.ts";

const IDENTITY: VerifiedIdentity = {
  uid: "uid-ana",
  email: "ana@example.com",
  emailVerified: true,
  provider: "password",
  name: null,
};
const ACCESS: UserAccess = {
  roles: [{ publicId: "role-1", name: "Soporte" }],
  permissions: ["users:read"],
  isSuperAdmin: false,
};
const profile = { firstName: "Ana", lastName: "Gómez" };
const CREATED: CreateUserAsAdminResult = { user: ANA, passwordResetLink: "https://reset.test/x" };

describe("controlador de autenticación", () => {
  let registerUser: StubUseCase<RegisterUserInput, PublicUser>;
  let createUserAsAdmin: StubUseCase<CreateUserAsAdminInput, CreateUserAsAdminResult>;
  let getUserAccess: StubUseCase<string, UserAccess>;
  let deps: AuthControllerDeps;

  beforeEach(() => {
    registerUser = StubUseCase.returning(ANA);
    createUserAsAdmin = StubUseCase.returning(CREATED);
    getUserAccess = StubUseCase.returning(ACCESS);
    deps = { registerUser, createUserAsAdmin, getUserAccess };
  });

  describe("register", () => {
    it("pasa la identidad verificada y el perfil al caso de uso y responde 201", async () => {
      const response = await createAuthController(deps).register(
        httpRequest({ body: profile, identity: IDENTITY }),
      );

      expect(registerUser.calls).toEqual([{ identity: IDENTITY, profile }]);
      expect(response).toEqual({ status: 201, body: { user: ANA } });
    });

    it("rechaza campos desconocidos (email, password, status) sin llamar al caso de uso", async () => {
      const result = createAuthController(deps).register(
        httpRequest({
          body: { ...profile, email: "x@example.com", password: "x" },
          identity: IDENTITY,
        }),
      );

      await expect(result).rejects.toMatchObject({ kind: "validation", code: "VALIDATION_ERROR" });
      expect(registerUser.calls).toEqual([]);
    });

    it("sin identidad verificada es un 401", async () => {
      await expect(
        createAuthController(deps).register(httpRequest({ body: profile })),
      ).rejects.toMatchObject({ kind: "unauthenticated" });
    });

    it("deja pasar los errores del caso de uso", async () => {
      deps.registerUser = StubUseCase.failing(
        new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" }),
      );

      await expect(
        createAuthController(deps).register(httpRequest({ body: profile, identity: IDENTITY })),
      ).rejects.toMatchObject({ code: "EMAIL_ALREADY_EXISTS" });
    });
  });

  describe("createUser", () => {
    const body = { email: "nuevo@example.com", ...profile, roleIds: ["r1"] };

    it("llama al caso de uso con quien lo pide y responde 201 con el enlace", async () => {
      const response = await createAuthController(deps).createUser(
        httpRequest({ body, user: ANA }),
      );

      expect(createUserAsAdmin.calls).toEqual([{ ...body, actorPublicId: ANA.publicId }]);
      expect(response).toEqual({ status: 201, body: CREATED });
    });

    it("no admite contraseña ni uid en el cuerpo", async () => {
      const result = createAuthController(deps).createUser(
        httpRequest({ body: { ...body, password: "x", firebaseUid: "u" }, user: ANA }),
      );

      await expect(result).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      expect(createUserAsAdmin.calls).toEqual([]);
    });
  });

  describe("me", () => {
    it("responde con el perfil, los nombres de los roles y los permisos", async () => {
      const response = await createAuthController(deps).me(httpRequest({ user: ANA }));

      expect(getUserAccess.calls).toEqual([ANA.publicId]);
      expect(response).toEqual({
        status: 200,
        body: { user: ANA, roles: ["Soporte"], permissions: ["users:read"] },
      });
    });

    it("sin usuario autenticado es un 401", async () => {
      await expect(createAuthController(deps).me(httpRequest())).rejects.toMatchObject({
        kind: "unauthenticated",
      });
    });
  });
});
