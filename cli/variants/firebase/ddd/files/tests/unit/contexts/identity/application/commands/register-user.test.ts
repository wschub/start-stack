import { beforeEach, describe, expect, it } from "vitest";
import type { VerifiedIdentity } from "../../../../../../src/contexts/identity/application/ports/identity-provider.ts";
import { RegisterUser } from "../../../../../../src/contexts/identity/application/commands/register-user.command.ts";
import { registrationPolicy } from "../../../../../helpers/settings-fakes.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";

const identity: VerifiedIdentity = {
  uid: "uid-ana",
  email: "Ana@Example.com",
  emailVerified: false,
  provider: "password",
  name: null,
};
const profile = { firstName: "Ana", lastName: "Gómez" };

describe("RegisterUser", () => {
  let users: InMemoryUserRepository;
  let register: RegisterUser;

  beforeEach(() => {
    users = new InMemoryUserRepository();
    register = new RegisterUser({ users, policy: registrationPolicy(true).policy });
  });

  it("crea el usuario local con el uid, el proveedor y el email del token", async () => {
    const result = await register.execute({ identity, profile });

    expect(result).toMatchObject({ email: "ana@example.com", firstName: "Ana", status: "ACTIVE" });
    const stored = await users.findByFirebaseUid("uid-ana");
    expect(stored).toMatchObject({ email: "ana@example.com", authProvider: "password" });
  });

  it("no devuelve ni el uid ni nada de credenciales", async () => {
    const result = await register.execute({ identity, profile });

    expect(JSON.stringify(result)).not.toMatch(/uid-ana|firebase|hash/i);
  });

  it("rechaza un token sin email", async () => {
    await expect(
      register.execute({ identity: { ...identity, email: null }, profile }),
    ).rejects.toMatchObject({ kind: "validation", code: "IDENTITY_WITHOUT_EMAIL" });
    expect(users.byEmail.size).toBe(0);
  });

  it("con requireEmailVerified rechaza un email sin verificar", async () => {
    const strict = new RegisterUser({
      users,
      requireEmailVerified: true,
      policy: registrationPolicy(true).policy,
    });

    await expect(strict.execute({ identity, profile })).rejects.toMatchObject({
      kind: "forbidden",
      code: "EMAIL_NOT_VERIFIED",
    });
    expect(users.byEmail.size).toBe(0);
  });

  it("con requireEmailVerified acepta un email verificado", async () => {
    const strict = new RegisterUser({
      users,
      requireEmailVerified: true,
      policy: registrationPolicy(true).policy,
    });

    await strict.execute({ identity: { ...identity, emailVerified: true }, profile });

    expect(users.byEmail.size).toBe(1);
  });

  it("rechaza un email ya registrado con otro uid (no enlaza cuentas solo)", async () => {
    await register.execute({ identity, profile });

    await expect(
      register.execute({ identity: { ...identity, uid: "uid-otro" }, profile }),
    ).rejects.toMatchObject({ kind: "conflict", code: "EMAIL_ALREADY_EXISTS" });
  });

  it("rechaza registrar dos veces al mismo uid", async () => {
    await register.execute({ identity, profile });

    await expect(
      register.execute({ identity: { ...identity, email: "otro@example.com" }, profile }),
    ).rejects.toMatchObject({ kind: "conflict", code: "IDENTITY_ALREADY_REGISTERED" });
  });

  it("valida el perfil con las reglas de User", async () => {
    await expect(
      register.execute({ identity, profile: { ...profile, firstName: " " } }),
    ).rejects.toMatchObject({ code: "INVALID_NAME" });
  });
});
