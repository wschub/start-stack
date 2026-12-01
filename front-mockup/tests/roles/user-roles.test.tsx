import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, API, MANAGER, rolesState, usersState } from "../msw/backend";
import { server } from "../setup";
import { openUsers, pickRowAction, rowOf } from "../users/helpers";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("es");
});

const puts = () => usersState.requests.filter((r) => r.method === "PUT");
const patches = () => usersState.requests.filter((r) => r.method === "PATCH");

async function editUser(email: string) {
  await pickRowAction(email, "Editar");
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("checkbox", { name: "Ventas" });
  return dialog;
}
const save = (dialog: HTMLElement) =>
  userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

describe("roles en el Sheet de edición de usuarios", () => {
  it("lista los roles con los del usuario marcados y guarda con PUT /users/:id/roles", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("user4@example.com");
    expect(within(dialog).getByRole("checkbox", { name: "Soporte" })).not.toBeChecked();

    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Ventas" }));
    await save(dialog);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(puts()).toEqual([
      { method: "PUT", path: "/users/user-4/roles", body: { roleIds: ["role-2"] } },
    ]);
    expect(within(rowOf("user4@example.com")).getByText("Ventas")).toBeVisible();
    // El conteo de la página de roles ya cambió en el servidor.
    expect(rolesState.items.find((r) => r.name === "Ventas")).toBeDefined();
  });

  it("marca los roles actuales y no hace PUT si el conjunto no cambió", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("user2@example.com");
    expect(within(dialog).getByRole("checkbox", { name: "Soporte" })).toBeChecked();

    const first = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(first);
    await userEvent.type(first, "Otro");
    await save(dialog);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(patches().map((r) => r.path)).toEqual(["/users/user-2"]);
    expect(puts()).toEqual([]);
  });

  it("guarda en orden perfil → estado → roles", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("user4@example.com");
    const first = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(first);
    await userEvent.type(first, "Nuevo");
    await userEvent.click(within(dialog).getByRole("switch", { name: "Cuenta activa" }));
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Ventas" }));
    await save(dialog);

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(usersState.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "PATCH /users/user-4",
      "PATCH /users/user-4/status",
      "PUT /users/user-4/roles",
    ]);
  });

  it("la columna de roles cambia al instante (optimista) y vuelve atrás si falla", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("user4@example.com");
    const release = rolesState.hold();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Ventas" }));
    await save(dialog);

    await waitFor(() =>
      expect(within(rowOf("user4@example.com")).getByText("Ventas")).toBeVisible(),
    );
    expect(usersState.items.find((u) => u.publicId === "user-4")?.roles).toEqual([]);
    rolesState.failNextWrite = true;
    release();

    await waitFor(() =>
      expect(within(rowOf("user4@example.com")).queryByText("Ventas")).not.toBeInTheDocument(),
    );
    expect(toast.error).toHaveBeenCalledWith("El servidor tuvo un problema. Inténtalo de nuevo.");
  });

  it("fallo parcial: el perfil queda guardado, los roles fallan con LAST_SUPER_ADMIN traducido y el panel sigue abierto", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("admin@example.com");
    const first = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(first);
    await userEvent.type(first, "Adela");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "SUPER_ADMIN" }));
    await save(dialog);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Siempre tiene que haber al menos un superadministrador activo.",
    );
    expect(usersState.items[0]?.firstName).toBe("Adela"); // el perfil sí se guardó
    expect(usersState.items[0]?.roles).toEqual(["SUPER_ADMIN"]); // los roles no cambiaron
    expect(screen.getByRole("dialog")).toBeVisible();
    await waitFor(() =>
      expect(within(rowOf("admin@example.com")).getByText("SUPER_ADMIN")).toBeVisible(),
    );
  });

  it("SUPER_ADMIN_REQUIRED: quien no es superadministrador no puede quitarlo, con aviso traducido", async () => {
    await openUsers(MANAGER);
    const dialog = await editUser("admin@example.com");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "SUPER_ADMIN" }));
    await save(dialog);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Solo un superadministrador puede cambiar a otro superadministrador.",
    );
  });

  it("solo aparece con roles:assign Y roles:read", async () => {
    MANAGER.me = { ...MANAGER.me, permissions: ["users:read", "users:update", "roles:read"] };
    const first = await openUsers(MANAGER);
    await pickRowAction("user4@example.com", "Editar");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Nombre")).toBeVisible();
    expect(within(dialog).queryByRole("checkbox", { name: "Ventas" })).not.toBeInTheDocument();
    first.unmount();

    MANAGER.me = { ...MANAGER.me, permissions: ["users:read", "users:update", "roles:assign"] };
    await openUsers(MANAGER);
    await pickRowAction("user4@example.com", "Editar");
    const second = await screen.findByRole("dialog");
    expect(within(second).queryByRole("checkbox", { name: "Ventas" })).not.toBeInTheDocument();
  });

  it("documenta el límite de 100 roles en el panel", async () => {
    await openUsers(ADMIN);
    const dialog = await editUser("user4@example.com");

    expect(
      within(dialog).getByText(
        "Los cambios de roles se aplican al instante. Se muestran hasta 100 roles.",
      ),
    ).toBeVisible();
  });
});

describe("sin la lista de roles no se guardan roles", () => {
  const unavailable = (response: () => Promise<Response> | Response) =>
    server.use(http.get(`${API}/roles`, response));

  it("si la lista falla: no hay casillas y guardar solo el perfil no envía PUT", async () => {
    unavailable(() => HttpResponse.json({ code: "INTERNAL_ERROR" }, { status: 500 }));
    await openUsers(ADMIN);
    await pickRowAction("user4@example.com", "Editar");
    const dialog = await screen.findByRole("dialog");
    const first = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(first);
    await userEvent.type(first, "Otro");

    expect(within(dialog).queryAllByRole("checkbox")).toHaveLength(0);
    await save(dialog);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(patches().map((r) => r.path)).toEqual(["/users/user-4"]);
    expect(puts()).toEqual([]);
  });

  it("mientras la lista carga: no hay casillas y no se envía ningún PUT", async () => {
    unavailable(() => new Promise<Response>(() => undefined)); // nunca responde
    // El listado de usuarios no depende de /roles: se puede abrir el Sheet con la lista pendiente.
    await openUsers(ADMIN);
    await pickRowAction("user4@example.com", "Editar");
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).queryByRole("checkbox", { name: "Ventas" })).not.toBeInTheDocument();
    await save(dialog);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(puts()).toEqual([]);
  });

  it("si un rol del usuario no está en la lista (más de 100), cambiar roles se bloquea con un aviso y no envía nada", async () => {
    usersState.items.find((u) => u.publicId === "user-4")!.roles = ["Fuera de la lista"];
    await openUsers(ADMIN);
    const dialog = await editUser("user4@example.com");

    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Ventas" }));
    await save(dialog);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "No se pudo cargar la lista de roles: los roles no se han guardado. Inténtalo de nuevo.",
    );
    expect(puts()).toEqual([]);
    expect(screen.getByRole("dialog")).toBeVisible();
  });
});
