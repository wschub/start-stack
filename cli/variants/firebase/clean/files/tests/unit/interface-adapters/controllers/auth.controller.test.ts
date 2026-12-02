import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../../../../src/entities/errors/app-error.ts";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../../src/interface-adapters/controllers/auth.controller.ts";
import type { UserAccess } from "../../../../src/use-cases/auth/get-user-access.use-case.ts";
import type { VerifiedIdentity } from "../../../../src/use-cases/auth/ports/identity-provider.ts";
import type { RegisterUserInput } from "../../../../src/use-cases/auth/register-user.use-case.ts";
import type { UpdateUserProfileInput } from "../../../../src/use-cases/users/update-user-profile.use-case.ts";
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

describe("controlador de autenticación", () => {
  let registerUser: StubUseCase<RegisterUserInput, PublicUser>;
  let getUserAccess: StubUseCase<string, UserAccess>;
  let updateUserProfile: StubUseCase<UpdateUserProfileInput, PublicUser>;
  let deps: AuthControllerDeps;

  beforeEach(() => {
    registerUser = StubUseCase.returning(ANA);
    getUserAccess = StubUseCase.returning(ACCESS);
    updateUserProfile = StubUseCase.returning(ANA);
    deps = {
      registerUser,
      getUserAccess,
      updateUserProfile,
      registrationPolicy: { isOpen: async () => true },
    };
  });

  describe("config", () => {
    it("describe lo que admite el backend: firebase, sin recuperar ni cambiar contraseña", async () => {
      const on = await createAuthController(deps).config(httpRequest());
      const off = await createAuthController({
        ...deps,
        registrationPolicy: { isOpen: async () => false },
      }).config(httpRequest());

      expect(on).toEqual({
        status: 200,
        body: {
          authProvider: "firebase",
          publicRegistration: true,
          passwordReset: false,
          passwordChange: false,
        },
      });
      expect(off).toMatchObject({ body: { publicRegistration: false } });
    });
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

  describe("updateMe", () => {
    it("edita el perfil de quien hace la petición y rechaza correo, estado, credenciales y cuerpo vacío", async () => {
      const controller = createAuthController(deps);

      const response = await controller.updateMe(
        httpRequest({ user: ANA, body: { firstName: "Anita", locale: "en" } }),
      );

      expect(updateUserProfile.calls).toEqual([
        { userPublicId: ANA.publicId, changes: { firstName: "Anita", locale: "en" } },
      ]);
      expect(response).toEqual({ status: 200, body: { user: ANA } });
      for (const body of [
        { email: "x@example.com" },
        { status: "INACTIVE" },
        { password: "x" },
        {},
      ]) {
        await expect(controller.updateMe(httpRequest({ user: ANA, body }))).rejects.toMatchObject({
          kind: "validation",
        });
      }
    });

    it("sin usuario autenticado es un 401", async () => {
      await expect(
        createAuthController(deps).updateMe(httpRequest({ body: { firstName: "X" } })),
      ).rejects.toMatchObject({ kind: "unauthenticated" });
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
