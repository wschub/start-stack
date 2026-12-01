import { beforeEach, describe, expect, it } from "vitest";
import { Role } from "../../../../../src/contexts/identity/domain/aggregates/role.ts";
import { SettingViewBuilder } from "../../../../../src/contexts/settings/application/services/setting-view.ts";
import { ListSettings } from "../../../../../src/contexts/settings/application/queries/list-settings.query.ts";
import { ResetSetting } from "../../../../../src/contexts/settings/application/commands/reset-setting.command.ts";
import { UpdateSetting } from "../../../../../src/contexts/settings/application/commands/update-setting.command.ts";
import { InMemoryRoleRepository } from "../../../../helpers/role-fakes.ts";
import { testSettings, type TestSettings } from "../../../../helpers/settings-fakes.ts";

const ACTOR = "00000000-0000-4000-8000-0000000000aa";
const ROLE_KEY = "default_registration_role";

describe("casos de uso de ajustes", () => {
  let roles: InMemoryRoleRepository;
  let ts: TestSettings;
  let list: ListSettings;
  let update: UpdateSetting;
  let reset: ResetSetting;

  const makeRole = async (name: string, permissions: string[]) => {
    const role = Role.create({ name, permissions });
    await roles.add(role);
    return role;
  };
  const patch = (key: string, value: unknown) =>
    update.execute({ key, value, actorPublicId: ACTOR, locale: "es" });

  beforeEach(() => {
    roles = new InMemoryRoleRepository();
    ts = testSettings({ roles });
    const views = new SettingViewBuilder({ inspectors: ts.inspectors });
    list = new ListSettings({ settings: ts.service, views });
    update = new UpdateSetting({
      settings: ts.service,
      registry: ts.registry,
      inspectors: ts.inspectors,
      views,
    });
    reset = new ResetSetting({ settings: ts.service, views });
  });

  describe("ListSettings", () => {
    it("lista el catálogo con etiqueta y descripción en el idioma pedido", async () => {
      const es = await list.execute("es");
      const en = await list.execute("en");

      expect(es[0]).toMatchObject({
        key: "public_registration",
        type: "boolean",
        group: "registration",
        value: false,
        default: false,
        source: "default",
        label: "Registro público",
        envVar: "PUBLIC_REGISTRATION",
        updatedAt: null,
        updatedBy: null,
      });
      expect(en[0]?.label).toBe("Public registration");
      expect(en[0]?.description).toContain("Anyone can create");
    });

    it("un ajuste de tipo role trae además el nombre resuelto del rol", async () => {
      const role = await makeRole("Lector", ["users:read"]);
      await patch(ROLE_KEY, role.publicId);

      const setting = (await list.execute("es")).find((s) => s.key === ROLE_KEY);

      expect(setting).toMatchObject({ value: role.publicId, valueLabel: "Lector", source: "db" });
      expect(setting?.warning).toBeUndefined();
    });

    it("sin rol por defecto, valueLabel es null", async () => {
      const setting = (await list.execute("es")).find((s) => s.key === ROLE_KEY);

      expect(setting).toMatchObject({ value: null, valueLabel: null });
    });

    it("avisa si el rol por defecto dejó de cumplir las reglas tras editarlo", async () => {
      const role = await makeRole("Lector", ["users:read"]);
      await patch(ROLE_KEY, role.publicId);
      await roles.update(role.update({ permissions: ["users:read", "users:update"] }));

      const setting = (await list.execute("es")).find((s) => s.key === ROLE_KEY);

      expect(setting?.warning).toBe("ROLE_NOT_READ_ONLY");
      expect(setting?.value).toBe(role.publicId);
    });

    it("avisa si el rol por defecto ya no existe (y valueLabel queda en null)", async () => {
      const role = await makeRole("Lector", ["users:read"]);
      await patch(ROLE_KEY, role.publicId);
      await roles.remove(role.publicId);

      const setting = (await list.execute("es")).find((s) => s.key === ROLE_KEY);

      expect(setting).toMatchObject({ warning: "UNKNOWN_ROLE", valueLabel: null });
    });
  });

  describe("UpdateSetting", () => {
    it("guarda el valor, anota quién y devuelve el ajuste con origen db", async () => {
      const view = await patch("public_registration", true);

      expect(view).toMatchObject({ value: true, source: "db" });
      expect(view.updatedBy?.publicId).toBe(ACTOR);
      expect(view.updatedAt).not.toBeNull();
      expect(await ts.service.get("public_registration")).toBe(true);
    });

    it("clave desconocida: 404 SETTING_NOT_FOUND", async () => {
      await expect(patch("nope", true)).rejects.toMatchObject({
        kind: "not_found",
        code: "SETTING_NOT_FOUND",
      });
    });

    it.each([["sí"], [1], [null], [{}], [undefined]])(
      "un valor %j no es un booleano: 400 con errors[{field:value, code:INVALID_SETTING_VALUE}]",
      async (value) => {
        await expect(patch("public_registration", value)).rejects.toMatchObject({
          kind: "validation",
          details: { issues: [{ field: "value", code: "INVALID_SETTING_VALUE" }] },
        });
        expect(ts.repo.rows.size).toBe(0);
      },
    );

    it("el rol por defecto debe ser un UUID o null", async () => {
      await expect(patch(ROLE_KEY, "Lector")).rejects.toMatchObject({
        details: { issues: [{ field: "value", code: "INVALID_SETTING_VALUE" }] },
      });
      await expect(patch(ROLE_KEY, null)).resolves.toMatchObject({ value: null });
    });

    it("rol por defecto: UNKNOWN_ROLE si no existe", async () => {
      await expect(patch(ROLE_KEY, "00000000-0000-4000-8000-00000000dead")).rejects.toMatchObject({
        details: { issues: [{ field: "value", code: "UNKNOWN_ROLE" }] },
      });
    });

    it("rol por defecto: SYSTEM_ROLE_NOT_ALLOWED para un rol de sistema (SUPER_ADMIN)", async () => {
      const superAdmin = await roles.findByName("SUPER_ADMIN");

      await expect(patch(ROLE_KEY, superAdmin?.publicId)).rejects.toMatchObject({
        details: { issues: [{ field: "value", code: "SYSTEM_ROLE_NOT_ALLOWED" }] },
      });
    });

    it.each([
      [["users:update"]],
      [["users:read", "roles:manage"]],
      [["roles:assign"]],
      [["users:manage"]],
    ])(
      "rol por defecto: ROLE_NOT_READ_ONLY si tiene permisos que no son de lectura (%j)",
      async (permissions) => {
        const role = await makeRole("Editor", permissions);

        await expect(patch(ROLE_KEY, role.publicId)).rejects.toMatchObject({
          details: { issues: [{ field: "value", code: "ROLE_NOT_READ_ONLY" }] },
        });
        expect(ts.repo.rows.size).toBe(0);
      },
    );

    it("acepta un rol de solo lectura, también el que no tiene permisos", async () => {
      const readOnly = await makeRole("Lector", ["users:read", "roles:read", "settings:read"]);
      const empty = await makeRole("Vacío", []);

      await expect(patch(ROLE_KEY, readOnly.publicId)).resolves.toMatchObject({
        valueLabel: "Lector",
      });
      await expect(patch(ROLE_KEY, empty.publicId)).resolves.toMatchObject({ valueLabel: "Vacío" });
    });
  });

  describe("ResetSetting", () => {
    it("quita el valor guardado y devuelve el del origen siguiente", async () => {
      await patch("public_registration", true);

      const view = await reset.execute("public_registration", "es");

      expect(view).toMatchObject({ value: false, source: "default", updatedBy: null });
      expect(ts.repo.rows.size).toBe(0);
    });

    it("clave desconocida: 404", async () => {
      await expect(reset.execute("nope", "es")).rejects.toMatchObject({
        code: "SETTING_NOT_FOUND",
      });
    });
  });
});
