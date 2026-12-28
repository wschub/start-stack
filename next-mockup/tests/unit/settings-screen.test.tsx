// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { SettingsScreen } from "@/features/settings/components/settings-screen";
import type { SettingRow } from "@/features/settings/settings-api";
import { type Call, fakeBrowser, show } from "./screen";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/settings" }));

const setting = (key: string, extra: Partial<SettingRow>): SettingRow => ({
  key,
  group: "registration",
  type: "boolean",
  value: false,
  source: "default",
  label: key,
  description: "",
  updatedAt: null,
  updatedBy: null,
  ...extra,
});
const OPEN = setting("public_registration", { label: "Registro público" });
const ROLE = setting("default_role", { label: "Rol por defecto", type: "role", value: null });
const LIMIT = setting("limite", { label: "Límite", type: "number", value: 5, source: "db" });
const ROLES = [{ publicId: "rol-1", name: "Lectura" }];

let calls: Call[];
let answer: () => Response | Promise<Response>;
beforeAll(() => {
  // Radix los usa al abrir una lista, y jsdom no los trae.
  Object.assign(Element.prototype, {
    hasPointerCapture: () => false,
    scrollIntoView: () => {},
  });
});
beforeEach(() => {
  router.refresh.mockReset();
  answer = () => Response.json({ setting: {} });
  calls = fakeBrowser(() => answer());
});
afterEach(cleanup);

const user = userEvent.setup({ pointerEventsCheck: 0 });
const click = (name: string) => user.click(screen.getByRole("button", { name }));
const open = (settings: SettingRow[], roles: typeof ROLES | "failed" = ROLES, canManage = true) =>
  show(
    <SettingsScreen
      settings={settings}
      canManage={canManage}
      roles={roles === "failed" ? undefined : roles}
    />,
  );

it("sin `settings:manage` se ven los valores y ningún control", () => {
  open([OPEN, { ...ROLE, valueLabel: "Lectura" }, LIMIT], "failed", false);
  const table = screen.getByRole("table");
  for (const role of ["switch", "combobox", "textbox", "spinbutton"]) {
    expect(within(table).queryByRole(role)).toBeNull();
  }
  expect(screen.queryByRole("button", { name: "Restablecer" })).toBeNull();
  expect(screen.getByText("Lectura")).toBeInTheDocument();
});

it("abrir el registro público pide confirmación; cerrarlo, no", async () => {
  open([OPEN]);
  await user.click(screen.getByRole("switch"));
  await screen.findByText("¿Abrir el registro público?");
  await click("Cancelar");
  expect(calls).toEqual([]);

  await user.click(screen.getByRole("switch"));
  await click("Abrir registro");
  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  // Sin cambio optimista: lo que se ve es lo que dice la API.
  expect(screen.getByRole("switch")).not.toBeChecked();
  cleanup();

  open([{ ...OPEN, value: true }]);
  await user.click(screen.getByRole("switch"));
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  expect(calls).toEqual(
    [true, false].map((value) => ({
      method: "PATCH",
      url: "/api/settings/public_registration",
      body: { value },
    })),
  );
});

it("un número se guarda como número, y solo al pulsar el botón", async () => {
  open([LIMIT]);
  const field = screen.getByLabelText("Límite");
  expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  await user.clear(field);
  await click("Guardar");
  expect(await screen.findByRole("alert")).toHaveTextContent("no es válido");
  expect(calls).toEqual([]);

  await user.type(field, "12");
  await click("Guardar");
  await vi.waitFor(() => expect(calls[0]?.body).toEqual({ value: 12 }));
});

it("el rol por defecto se elige por nombre y «Ninguno» es null", async () => {
  open([ROLE]);
  await user.click(screen.getByRole("combobox", { name: "Rol por defecto" }));
  await user.click(await screen.findByRole("option", { name: "Lectura" }));
  await vi.waitFor(() => expect(calls[0]?.body).toEqual({ value: "rol-1" }));
  cleanup();

  open([{ ...ROLE, value: "rol-1" }]);
  await user.click(screen.getByRole("combobox", { name: "Rol por defecto" }));
  await user.click(await screen.findByRole("option", { name: "Ninguno" }));
  await vi.waitFor(() => expect(calls[1]?.body).toEqual({ value: null }));
});

it("sin poder leer los roles, el rol por defecto no se puede cambiar", () => {
  open([ROLE], "failed");
  expect(screen.queryByRole("combobox", { name: "Rol por defecto" })).toBeNull();
});

it("un rol que ya no se puede elegir se ve, con su aviso", () => {
  open([{ ...ROLE, value: "rol-9", valueLabel: "Antiguo", warning: "ROLE_NOT_READ_ONLY" }]);
  expect(screen.getByRole("combobox", { name: "Rol por defecto" })).toHaveTextContent("Antiguo");
  expect(screen.getByRole("status")).toHaveTextContent("ya no es de solo lectura");
});

it("restablecer pide confirmación", async () => {
  open([LIMIT]);
  await click("Restablecer");
  await screen.findByText("¿Restablecer «Límite»?");
  await click("Restablecer");
  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  expect(calls).toEqual([{ method: "DELETE", url: "/api/settings/limite", body: undefined }]);
});

it("el motivo de un fallo sigue a la vista después de volver a leer la página", async () => {
  // Como hace el servidor: cada lectura trae objetos nuevos.
  let read = () => {};
  function Server() {
    const [, setCount] = useState(0);
    read = () => setCount((count) => count + 1);
    return <SettingsScreen settings={[{ ...LIMIT }]} canManage roles={[...ROLES]} />;
  }
  router.refresh.mockImplementation(() => read());
  answer = () =>
    Response.json(
      { code: "VALIDATION_ERROR", errors: [{ field: "value", code: "INVALID_SETTING_VALUE" }] },
      { status: 400 },
    );
  show(<Server />);
  await user.type(screen.getByLabelText("Límite"), "0");
  await click("Guardar");

  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  expect(await screen.findByRole("alert")).toHaveTextContent("no es válido");
  expect(screen.getByLabelText("Límite")).toHaveValue(50);
});

it("sin conexión se dice y no se vuelve a leer", async () => {
  answer = () => Promise.reject(new TypeError("fetch failed"));
  open([{ ...OPEN, value: true }]);
  await user.click(screen.getByRole("switch"));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar");
  expect(router.refresh).not.toHaveBeenCalled();
});
