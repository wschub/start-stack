import { describe, expect, it } from "vitest";
import { AUTH_SETTINGS } from "../../../../src/use-cases/auth/settings.ts";
import { settingSchemas } from "../../../../src/use-cases/settings/schemas.ts";
import {
  SettingRegistry,
  type SettingDefinition,
} from "../../../../src/use-cases/settings/setting.ts";

const base: SettingDefinition = {
  key: "page_size",
  type: "number",
  group: "ui",
  default: 20,
  failSafe: 20,
  schema: settingSchemas.number({ min: 1, max: 100 }),
  label: { es: "Tamaño de página", en: "Page size" },
  description: { es: "Filas por página", en: "Rows per page" },
};

describe("SettingRegistry", () => {
  it("registra el catálogo de auth y lo agrupa", () => {
    const registry = new SettingRegistry([...AUTH_SETTINGS]);

    expect(registry.list().map((s) => s.key)).toEqual([
      "public_registration",
      "default_registration_role",
    ]);
    expect(registry.groups().map((g) => g.group)).toEqual(["registration"]);
    expect(registry.has("public_registration")).toBe(true);
    expect(registry.get("nope")).toBeUndefined();
  });

  it("public_registration nace cerrado y su failSafe también lo está", () => {
    const setting = new SettingRegistry([...AUTH_SETTINGS]).get("public_registration");

    expect(setting?.default).toBe(false);
    expect(setting?.failSafe).toBe(false);
    expect(setting?.envVar).toBe("PUBLIC_REGISTRATION");
  });

  it.each(["PageSize", "page-size", "1page", "page__size", ""])("rechaza la clave %j", (key) => {
    expect(() => new SettingRegistry([{ ...base, key }])).toThrow(/Invalid setting key/);
  });

  it("rechaza claves repetidas", () => {
    expect(() => new SettingRegistry([base, base])).toThrow(/Duplicate setting key/);
  });

  it("exige que el default y el failSafe cumplan el propio esquema", () => {
    expect(() => new SettingRegistry([{ ...base, default: 500 }])).toThrow(/default/);
    expect(() => new SettingRegistry([{ ...base, failSafe: "x" }])).toThrow(/failSafe/);
  });

  it("un enum necesita opciones", () => {
    const enumSetting: SettingDefinition = {
      ...base,
      key: "theme",
      type: "enum",
      default: "light",
      failSafe: "light",
      schema: settingSchemas.enum(["light", "dark"]),
    };

    expect(() => new SettingRegistry([enumSetting])).toThrow(/needs options/);
    expect(
      () => new SettingRegistry([{ ...enumSetting, options: ["light", "dark"] }]),
    ).not.toThrow();
  });

  it.each([
    "JWT_ACCESS_SECRET",
    "DATABASE_URL",
    "FIREBASE_PRIVATE_KEY",
    "SMTP_PASSWORD",
    "API_TOKEN",
  ])("un ajuste no puede leer un secreto de .env (%s)", (envVar) => {
    expect(() => new SettingRegistry([{ ...base, envVar }])).toThrow(/secrets belong in .env/);
  });

  it("los esquemas de valor validan por tipo", () => {
    expect(settingSchemas.boolean().safeParse("true").success).toBe(false);
    expect(settingSchemas.number({ min: 1, max: 5 }).safeParse(6).success).toBe(false);
    expect(settingSchemas.enum(["a", "b"]).safeParse("c").success).toBe(false);
    expect(settingSchemas.string({ max: 3 }).safeParse("abcd").success).toBe(false);
    expect(settingSchemas.roleOrNull().safeParse(null).success).toBe(true);
    expect(settingSchemas.roleOrNull().safeParse("no-es-uuid").success).toBe(false);
  });
});
