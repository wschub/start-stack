// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PARAMS } from "@/components/data-table/url-state";
import { RolesScreen } from "@/features/roles/components/roles-screen";
import type { RoleRow } from "@/features/roles/roles-api";
import { type Call, fakeBrowser, show } from "./screen";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/roles" }));

const SALES: RoleRow = {
  publicId: "rol-1",
  name: "Ventas",
  description: null,
  isSystem: false,
  permissions: ["users:read"],
  userCount: 2,
  createdAt: "2026-01-02T03:04:05.000Z",
};
const SYSTEM: RoleRow = { ...SALES, publicId: "rol-0", name: "SUPER_ADMIN", isSystem: true };
const GROUPS = [
  {
    module: "users",
    permissions: [
      { key: "users:read", label: "Ver usuarios" },
      { key: "users:update", label: "Editar usuarios" },
    ],
  },
];

let calls: Call[];
let answer: () => Response | Promise<Response>;
beforeEach(() => {
  router.refresh.mockReset();
  answer = () => Response.json({ role: {} });
  calls = fakeBrowser(() => answer());
});
afterEach(cleanup);

const user = userEvent.setup({ pointerEventsCheck: 0 });
const open = (canManage = true, groups: typeof GROUPS | undefined = GROUPS) =>
  show(
    <RolesScreen
      canManage={canManage}
      page={{ data: [SYSTEM, SALES], meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 } }}
      params={DEFAULT_PARAMS}
      groups={groups}
    />,
  );
async function menu(name: string, action: string) {
  const line = screen.getByText(name).closest("tr") as HTMLElement;
  await user.click(within(line).getAllByRole("button").at(-1) as HTMLElement);
  return screen.findByRole("menuitem", { name: new RegExp(action) });
}
async function edit() {
  await user.click(await menu("Ventas", "Editar"));
  return screen.findByRole("dialog");
}
const click = (name: string) => user.click(screen.getByRole("button", { name }));

it("sin `roles:manage`, solo la tabla", () => {
  open(false, undefined);
  expect(screen.getByText("Ventas")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Nuevo rol" })).toBeNull();
  // Ordenar y columnas, pero ningún menú de acciones.
  expect(screen.queryByRole("columnheader", { name: "Acciones" })).toBeNull();
});

it("un rol de sistema no se edita ni se borra", async () => {
  open();
  for (const action of ["Editar", "Eliminar"]) {
    expect(await menu("SUPER_ADMIN", action)).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
  }
});

it("crear manda el rol con sus permisos, y vuelve a leer la página", async () => {
  open();
  await click("Nuevo rol");
  const panel = await screen.findByRole("dialog");
  await user.type(within(panel).getByLabelText("Nombre"), " Lectura ");
  await user.click(within(panel).getByRole("checkbox", { name: /Ver usuarios/ }));
  await click("Crear");

  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  expect(calls).toEqual([
    {
      method: "POST",
      url: "/api/roles",
      body: { name: "Lectura", description: null, permissions: ["users:read"] },
    },
  ]);
});

it("editar manda solo lo que cambió; sin cambios, nada", async () => {
  open();
  await edit();
  await click("Guardar");
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls).toEqual([]);

  const panel = await edit();
  await user.click(within(panel).getByRole("checkbox", { name: /Editar usuarios/ }));
  await click("Guardar");
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toEqual({
    method: "PATCH",
    url: "/api/roles/rol-1",
    body: { permissions: ["users:read", "users:update"] },
  });
});

it("sin el catálogo se dice, y se puede editar el resto sin tocar los permisos", async () => {
  show(
    <RolesScreen
      canManage
      page={{ data: [SALES], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }}
      params={DEFAULT_PARAMS}
      groups={undefined}
    />,
  );
  const panel = await edit();
  expect(within(panel).getByRole("status")).toHaveTextContent("No se pudo cargar la lista");
  await user.type(within(panel).getByLabelText("Descripción"), "Tienda");
  await click("Guardar");
  await vi.waitFor(() => expect(calls[0]?.body).toEqual({ description: "Tienda" }));
});

it("un nombre repetido y un permiso desconocido se dicen en su sitio", async () => {
  open();
  const panel = await edit();
  const name = within(panel).getByLabelText("Nombre");
  await user.type(name, "x");
  answer = () => Response.json({ code: "ROLE_NAME_TAKEN" }, { status: 409 });
  await click("Guardar");
  await vi.waitFor(() => expect(name).toBeInvalid());

  answer = () =>
    Response.json(
      { code: "UNKNOWN_PERMISSION", errors: [{ field: "permissions", code: "users:viejo" }] },
      { status: 400 },
    );
  await user.type(name, "y");
  await click("Guardar");
  await within(panel).findByText(/users:viejo/);
  expect(router.refresh).not.toHaveBeenCalled();
  await click("Cancelar");
  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
});

it("borrar pide confirmación y dice a cuántas personas afecta", async () => {
  answer = () => new Response(null, { status: 204 });
  open();
  await user.click(await menu("Ventas", "Eliminar"));
  await screen.findByText("2 usuarios perderán este rol.");
  await click("Cancelar");
  expect(calls).toEqual([]);

  await user.click(await menu("Ventas", "Eliminar"));
  await user.click(await screen.findByRole("button", { name: "Eliminar" }));
  await screen.findByText("Rol eliminado.");
  expect(calls).toEqual([{ method: "DELETE", url: "/api/roles/rol-1", body: undefined }]);
  expect(router.refresh).toHaveBeenCalledOnce();
});

it("si borrar falla se dice; sin conexión, la tabla se queda como estaba", async () => {
  answer = () => Promise.reject(new TypeError("fetch failed"));
  open();
  await user.click(await menu("Ventas", "Eliminar"));
  await user.click(await screen.findByRole("button", { name: "Eliminar" }));
  await screen.findByText(/No se pudo conectar/);
  expect(router.refresh).not.toHaveBeenCalled();
});
