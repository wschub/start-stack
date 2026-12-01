import { beforeEach, describe, expect, it } from "vitest";
import { User } from "../../../../src/entities/user.ts";
import { IdentifyUser } from "../../../../src/use-cases/auth/identify-user.use-case.ts";
import { VerifyIdentity } from "../../../../src/use-cases/auth/verify-identity.use-case.ts";
import { InMemoryUserRepository } from "../../../helpers/fakes.ts";
import { FakeAccessTokenService, FakeIdentityProvider } from "../../../helpers/session-fakes.ts";

describe("IdentifyUser", () => {
  let users: InMemoryUserRepository;
  let identify: IdentifyUser;
  let ana: User;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    identify = new IdentifyUser({ accessTokens: new FakeAccessTokenService(), users });
    ana = User.create({
      email: "ana@example.com",
      firebaseUid: "uid-ana",
      authProvider: "password",
      firstName: "Ana",
      lastName: "Gómez",
    });
    await users.add(ana);
  });

  it("devuelve los datos públicos del dueño del token, sin uid ni credenciales", async () => {
    const user = await identify.execute("access:uid-ana");

    expect(user).toMatchObject({ publicId: ana.publicId, email: "ana@example.com" });
    expect(JSON.stringify(user)).not.toMatch(/uid-ana|firebase|hash/i);
  });

  it("un token válido sin usuario local es 401 USER_NOT_REGISTERED", async () => {
    await expect(identify.execute("access:uid-nuevo")).rejects.toMatchObject({
      kind: "unauthenticated",
      code: "USER_NOT_REGISTERED",
    });
  });

  it("rechaza el token vigente de una cuenta desactivada", async () => {
    await users.update(ana.deactivate());

    await expect(identify.execute("access:uid-ana")).rejects.toMatchObject({
      kind: "forbidden",
      code: "ACCOUNT_INACTIVE",
    });
  });

  it.each([
    ["expired", "TOKEN_EXPIRED"],
    ["malformed", "MALFORMED_TOKEN"],
    ["basura", "INVALID_TOKEN"],
  ])("un token %s es 401 %s", async (token, code) => {
    await expect(identify.execute(token)).rejects.toMatchObject({
      kind: "unauthenticated",
      code,
    });
  });

  it("un fallo del proveedor o de la base no se convierte en 401", async () => {
    const identity = new FakeIdentityProvider();
    identity.verifyIdToken = async () => {
      throw new Error("sin red");
    };
    await expect(new IdentifyUser({ accessTokens: identity, users }).execute("x")).rejects.toThrow(
      "sin red",
    );

    users.findByFirebaseUid = async () => {
      throw new Error("conexión perdida");
    };
    await expect(identify.execute("access:uid-ana")).rejects.toThrow("conexión perdida");
  });
});

describe("VerifyIdentity", () => {
  it("devuelve la identidad que verifica el proveedor", async () => {
    const identity = new FakeIdentityProvider();
    identity.addAccount("uid-ana", "ana@example.com", "google.com");

    const verified = await new VerifyIdentity({ accessTokens: identity }).execute("access:uid-ana");

    expect(verified).toMatchObject({ uid: "uid-ana", provider: "google.com" });
  });

  it("traduce un token vencido a 401", async () => {
    await expect(
      new VerifyIdentity({ accessTokens: new FakeIdentityProvider() }).execute("expired"),
    ).rejects.toMatchObject({ kind: "unauthenticated", code: "TOKEN_EXPIRED" });
  });
});
