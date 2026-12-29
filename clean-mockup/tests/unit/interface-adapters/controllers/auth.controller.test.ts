import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../../../../src/entities/errors/app-error.ts";
import {
  type AuthControllerDeps,
  createAuthController,
} from "../../../../src/interface-adapters/controllers/auth.controller.ts";
import type { ChangePasswordInput } from "../../../../src/use-cases/auth/change-password.use-case.ts";
import type {
  AuthenticatedUser,
  AuthenticateUserInput,
} from "../../../../src/use-cases/auth/authenticate-user.use-case.ts";
import type { UserAccess } from "../../../../src/use-cases/auth/get-user-access.use-case.ts";
import type {
  SessionTokens,
  VerifiedPassword,
} from "../../../../src/use-cases/auth/issue-session.use-case.ts";
import type { RegisterUserInput } from "../../../../src/use-cases/auth/register-user.use-case.ts";
import type { UpdateUserProfileInput } from "../../../../src/use-cases/users/update-user-profile.use-case.ts";
import type { PublicUser } from "../../../../src/use-cases/users/public-user.ts";
import { ANA, httpRequest } from "../../../helpers/http-request.ts";
import { StubUseCase } from "../../../helpers/use-case-fakes.ts";

const VERIFIED: VerifiedPassword = { publicId: ANA.publicId, passwordHash: "hash-comprobado" };
const EXPIRES = new Date("2026-11-22T10:00:00Z");
const SESSION: SessionTokens = {
  accessToken: "access-1",
  accessTokenExpiresIn: 3600,
  refreshToken: "refresh-1",
  refreshTokenExpiresAt: EXPIRES,
};
const ACCESS: UserAccess = {
  roles: [{ publicId: "role-1", name: "Soporte" }],
  permissions: ["users:read"],
  isSuperAdmin: false,
};
const registration = {
  email: "ana@example.com",
  password: "una-clave-bastante-larga",
  firstName: "Ana",
  lastName: "Gómez",
};

describe("controlador de autenticación", () => {
  let registerUser: StubUseCase<RegisterUserInput, PublicUser>;
  let authenticateUser: StubUseCase<AuthenticateUserInput, AuthenticatedUser>;
  let issueSession: StubUseCase<VerifiedPassword, SessionTokens>;
  let getUserAccess: StubUseCase<string, UserAccess>;
  let updateUserProfile: StubUseCase<UpdateUserProfileInput, PublicUser>;
  let changePassword: StubUseCase<ChangePasswordInput, VerifiedPassword>;
  let deps: AuthControllerDeps;

  beforeEach(() => {
    registerUser = StubUseCase.returning(ANA);
    authenticateUser = StubUseCase.returning({ user: ANA, verified: VERIFIED });
    issueSession = StubUseCase.returning(SESSION);
    getUserAccess = StubUseCase.returning(ACCESS);
    updateUserProfile = StubUseCase.returning(ANA);
    changePassword = StubUseCase.returning(VERIFIED);
    deps = {
      registerUser,
      authenticateUser,
      issueSession,
      getUserAccess,
      updateUserProfile,
      changePassword,
      refreshCookie: { secure: true, sameSite: "strict" },
      registrationPolicy: { isOpen: async () => true },
    };
  });

  describe("register", () => {
    it("pasa el cuerpo validado al caso de uso y responde 201 con el usuario", async () => {
      const response = await createAuthController(deps).register(
        httpRequest({ body: registration }),
      );

      expect(registerUser.calls).toEqual([registration]);
      expect(response).toEqual({ status: 201, body: { user: ANA } });
    });

    it("rechaza un cuerpo con campos desconocidos sin llamar al caso de uso", async () => {
      const result = createAuthController(deps).register(
        httpRequest({ body: { ...registration, role: "SUPER_ADMIN" } }),
      );

      await expect(result).rejects.toMatchObject({ kind: "validation", code: "VALIDATION_ERROR" });
      expect(registerUser.calls).toEqual([]);
    });

    it("deja pasar los errores del caso de uso", async () => {
      deps.registerUser = StubUseCase.failing(
        new AppError("conflict", { code: "EMAIL_ALREADY_EXISTS" }),
      );

      await expect(
        createAuthController(deps).register(httpRequest({ body: registration })),
      ).rejects.toMatchObject({ code: "EMAIL_ALREADY_EXISTS" });
    });
  });

  describe("login", () => {
    const credentials = { email: "ana@example.com", password: "una-clave-bastante-larga" };

    it("autentica, abre la sesión del usuario y responde con el access token", async () => {
      const response = await createAuthController(deps).login(httpRequest({ body: credentials }));

      expect(authenticateUser.calls).toEqual([credentials]);
      expect(issueSession.calls).toEqual([VERIFIED]);
      expect(JSON.stringify(response)).not.toContain(VERIFIED.passwordHash);
      expect(response).toMatchObject({
        status: 200,
        body: { accessToken: "access-1", tokenType: "Bearer", expiresIn: 3600, user: ANA },
      });
    });

    it("el refresh token viaja solo en una cookie HttpOnly limitada a /auth", async () => {
      const response = await createAuthController(deps).login(httpRequest({ body: credentials }));

      expect(response).toMatchObject({
        cookies: [
          {
            name: "refresh_token",
            value: "refresh-1",
            expires: EXPIRES,
            httpOnly: true,
            secure: true,
            sameSite: "strict",
            path: "/auth",
          },
        ],
      });
      expect(JSON.stringify("body" in response ? response.body : "")).not.toContain("refresh-1");
    });

    it("si las credenciales no valen no se abre ninguna sesión", async () => {
      deps.authenticateUser = StubUseCase.failing(
        new AppError("unauthenticated", { code: "INVALID_CREDENTIALS" }),
      );

      await expect(
        createAuthController(deps).login(httpRequest({ body: credentials })),
      ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
      expect(issueSession.calls).toEqual([]);
    });
  });

  describe("config", () => {
    it("describe lo que admite el backend: jwt, con el registro según el ajuste public_registration", async () => {
      const on = await createAuthController(deps).config(httpRequest());
      const off = await createAuthController({
        ...deps,
        registrationPolicy: { isOpen: async () => false },
      }).config(httpRequest());

      expect(on).toEqual({
        status: 200,
        body: {
          authProvider: "jwt",
          publicRegistration: true,
          passwordReset: true,
          passwordChange: true,
        },
      });
      expect(off).toMatchObject({ body: { publicRegistration: false } });
    });
  });

  describe("changePassword", () => {
    const body = {
      currentPassword: "una-clave-bastante-larga",
      newPassword: "otra-clave-bastante-larga",
    };

    it("cambia la contraseña de quien llama y le abre una sesión nueva (token en el cuerpo, refresh en la cookie)", async () => {
      const response = await createAuthController(deps).changePassword(
        httpRequest({ user: ANA, body }),
      );

      expect(changePassword.calls).toEqual([{ userPublicId: ANA.publicId, ...body }]);
      expect(issueSession.calls).toEqual([VERIFIED]);
      expect(JSON.stringify(response)).not.toContain(VERIFIED.passwordHash);
      expect(response).toMatchObject({
        status: 200,
        body: { accessToken: "access-1", tokenType: "Bearer", expiresIn: 3600 },
        cookies: [{ name: "refresh_token", value: "refresh-1", httpOnly: true, path: "/auth" }],
      });
    });

    it("si el caso de uso falla no se abre ninguna sesión", async () => {
      deps.changePassword = StubUseCase.failing(
        new AppError("validation", { code: "SAME_PASSWORD" }),
      );

      await expect(
        createAuthController(deps).changePassword(httpRequest({ user: ANA, body })),
      ).rejects.toMatchObject({ code: "SAME_PASSWORD" });
      expect(issueSession.calls).toEqual([]);
    });

    it("rechaza cuerpos con campos desconocidos o incompletos sin llamar al caso de uso", async () => {
      const controller = createAuthController(deps);

      await expect(
        controller.changePassword(httpRequest({ user: ANA, body: { ...body, role: "x" } })),
      ).rejects.toMatchObject({ kind: "validation" });
      await expect(
        controller.changePassword(httpRequest({ user: ANA, body: { currentPassword: "x" } })),
      ).rejects.toMatchObject({ kind: "validation" });
      expect(changePassword.calls).toEqual([]);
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
    it("devuelve el perfil con los nombres de sus roles y sus permisos", async () => {
      const response = await createAuthController(deps).me(httpRequest({ user: ANA }));

      expect(getUserAccess.calls).toEqual([ANA.publicId]);
      expect(response).toEqual({
        status: 200,
        body: { user: ANA, roles: ["Soporte"], permissions: ["users:read"] },
      });
    });

    it("sin usuario identificado responde que falta autenticación", async () => {
      await expect(createAuthController(deps).me(httpRequest())).rejects.toMatchObject({
        kind: "unauthenticated",
      });
    });
  });
});
