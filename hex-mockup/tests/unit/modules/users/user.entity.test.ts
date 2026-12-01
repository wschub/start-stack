import { describe, expect, it } from "vitest";
import { User } from "../../../../src/modules/users/domain/entities/user.entity.ts";
import { AppError } from "../../../../src/shared/errors/app-error.ts";

const base = {
  email: "ana@example.com",
  passwordHash: "hash",
  firstName: "Ana",
  lastName: "Gómez",
};
const fixedId = () => "11111111-1111-4111-8111-111111111111";
const january = () => new Date("2026-01-01T00:00:00Z");
const february = () => new Date("2026-02-01T00:00:00Z");

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
  } catch (error) {
    return error instanceof AppError ? error.code : "NOT_AN_APP_ERROR";
  }
  return undefined;
}

describe("User", () => {
  it("se crea activo, con idioma por defecto y publicId generado", () => {
    const user = User.create(base, { generateId: fixedId, now: january });
    expect(user.publicId).toBe("11111111-1111-4111-8111-111111111111");
    expect(user.status).toBe("ACTIVE");
    expect(user.isActive()).toBe(true);
    expect(user.locale).toBe("es");
    expect(user.countryDefault).toBeNull();
    expect(user.mobilePhone).toBeNull();
    expect(user.createdAt).toEqual(january());
    expect(user.updatedAt).toEqual(january());
  });

  it("normaliza el email (espacios y mayúsculas)", () => {
    expect(User.create({ ...base, email: "  Ana@Example.COM " }).email).toBe("ana@example.com");
  });

  it("rechaza un email inválido", () => {
    expect(codeOf(() => User.create({ ...base, email: "no-es-email" }))).toBe("INVALID_EMAIL");
  });

  it.each(["firstName", "lastName"] as const)("exige %s no vacío", (field) => {
    expect(codeOf(() => User.create({ ...base, [field]: "   " }))).toBe("INVALID_NAME");
  });

  it("normaliza el país a mayúsculas y rechaza códigos inválidos", () => {
    expect(User.create({ ...base, countryDefault: "co" }).countryDefault).toBe("CO");
    expect(codeOf(() => User.create({ ...base, countryDefault: "COL" }))).toBe("INVALID_COUNTRY");
  });

  it("acepta teléfonos E.164 y rechaza otros formatos", () => {
    expect(User.create({ ...base, mobilePhone: "+573001234567" }).mobilePhone).toBe(
      "+573001234567",
    );
    expect(codeOf(() => User.create({ ...base, mobilePhone: "3001234567" }))).toBe("INVALID_PHONE");
    expect(codeOf(() => User.create({ ...base, mobilePhone: "+57 300 123" }))).toBe(
      "INVALID_PHONE",
    );
  });

  it("acepta idiomas soportados y rechaza el resto", () => {
    expect(User.create({ ...base, locale: "en" }).locale).toBe("en");
    expect(codeOf(() => User.create({ ...base, locale: "fr" }))).toBe("INVALID_LOCALE");
  });

  it("no permite modificar el publicId", () => {
    const user = User.create(base);
    expect(() => {
      (user as { publicId: string }).publicId = "otro";
    }).toThrow(TypeError);
  });

  it("se desactiva y se reactiva sin cambiar su identidad ni mutar el original", () => {
    const user = User.create(base, { generateId: fixedId, now: january });
    const inactive = user.deactivate(february);
    expect(inactive.status).toBe("INACTIVE");
    expect(inactive.isActive()).toBe(false);
    expect(inactive.publicId).toBe(user.publicId);
    expect(inactive.createdAt).toEqual(january());
    expect(inactive.updatedAt).toEqual(february());
    expect(user.status).toBe("ACTIVE");
    expect(inactive.activate(february).status).toBe("ACTIVE");
  });

  it("se reconstruye desde persistencia sin cambiar sus datos", () => {
    const user = User.create(
      { ...base, countryDefault: "CO", mobilePhone: "+573001234567", locale: "en" },
      { generateId: fixedId, now: january },
    );
    const restored = User.restore(user.toProps());
    expect(restored.toProps()).toEqual(user.toProps());
  });

  describe("updateProfile", () => {
    const user = () => User.create(base, { generateId: fixedId, now: january });

    it("cambia solo los campos indicados, valida y deja intactos el correo y el estado", () => {
      const original = user();

      const changed = original.updateProfile(
        { firstName: "  Anita ", countryDefault: "co", mobilePhone: "+573001234567", locale: "en" },
        february,
      );

      expect(changed).toMatchObject({
        firstName: "Anita",
        lastName: "Gómez",
        countryDefault: "CO",
        mobilePhone: "+573001234567",
        locale: "en",
        email: "ana@example.com",
        status: "ACTIVE",
        publicId: original.publicId,
      });
      expect(changed.updatedAt).toEqual(february());
      expect(changed.createdAt).toEqual(january());
      expect(original.firstName).toBe("Ana");
    });

    it("null borra el país y el teléfono; undefined no los toca", () => {
      const withData = user().updateProfile({ countryDefault: "CO", mobilePhone: "+573001234567" });

      const cleared = withData.updateProfile({ mobilePhone: null });

      expect(cleared.mobilePhone).toBeNull();
      expect(cleared.countryDefault).toBe("CO");
    });

    it.each([
      [{ firstName: "  " }, "INVALID_NAME"],
      [{ lastName: "" }, "INVALID_NAME"],
      [{ countryDefault: "COL" }, "INVALID_COUNTRY"],
      [{ mobilePhone: "3001234567" }, "INVALID_PHONE"],
      [{ locale: "fr" }, "INVALID_LOCALE"],
    ])("rechaza %j con %s", (changes, code) => {
      expect(codeOf(() => user().updateProfile(changes))).toBe(code);
    });
  });
});

describe("User.mustChangePassword", () => {
  it("por defecto es falso (registro, superadministrador…)", () => {
    expect(User.create(base).mustChangePassword).toBe(false);
  });

  it("puede crearse con la marca (alta por un administrador) y viaja en toProps/restore", () => {
    const user = User.create({ ...base, mustChangePassword: true });

    expect(user.mustChangePassword).toBe(true);
    expect(User.restore(user.toProps()).mustChangePassword).toBe(true);
  });

  it("cambiar la contraseña la quita; cambiar el perfil o el estado no la toca", () => {
    const user = User.create({ ...base, mustChangePassword: true });

    expect(user.updateProfile({ firstName: "Bea" }).mustChangePassword).toBe(true);
    expect(user.deactivate().activate().mustChangePassword).toBe(true);
    expect(user.changePassword("nuevo-hash").mustChangePassword).toBe(false);
  });
});

describe("User.passwordChangedAt", () => {
  it("empieza en null y viaja en toProps/restore", () => {
    const user = User.create(base);

    expect(user.passwordChangedAt).toBeNull();
    expect(User.restore(user.toProps()).passwordChangedAt).toBeNull();
  });

  it("changePassword anota cuándo; el perfil y el estado no lo tocan", () => {
    const changed = User.create(base).changePassword("nuevo-hash", february);

    expect(changed.passwordChangedAt).toEqual(february());
    expect(changed.updateProfile({ firstName: "Bea" }).passwordChangedAt).toEqual(february());
    expect(changed.deactivate().passwordChangedAt).toEqual(february());
    expect(User.restore(changed.toProps()).passwordChangedAt).toEqual(february());
  });
});
