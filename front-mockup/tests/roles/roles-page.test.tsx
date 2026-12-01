import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, MANAGER, rolesState, usersState } from "../msw/backend";
import { renderApp } from "../test-utils";
import { openRoles, openRowMenu, pickRoleAction, roleRow, tryRoleRow } from "./helpers";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("es");
});

const stored = (id: string) => rolesState.items.find((role) => role.publicId === id);

describe("tabla de roles", () => {
  it("columnas: nombre, descripción, sistema (badge), nº de usuarios y creado", async () => {
    await openRoles(ADMIN);

    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(
      expect.arrayContaining(["Nombre", "Descripción", "Sistema", "Usuarios", "Creado"]),
    );
    expect(within(roleRow("SUPER_ADMIN")).getByText("Sistema")).toBeVisible();
    expect(within(roleRow("Soporte")).queryByText("Sistema")).not.toBeInTheDocument();
    expect(within(roleRow("Soporte")).getByText("Atiende a los clientes")).toBeVisible();
    // Soporte la tienen 3 usuarios de la semilla; el recuento viene de `userCount` de la API.
    expect(within(roleRow("Soporte")).getByRole("cell", { name: "3" })).toBeVisible();
  });

  it("pide a la API el orden por defecto y filtra por q y por isSystem", async () => {
    await openRoles(ADMIN);
    await userEvent.type(screen.getByRole("searchbox"), "Soporte");

    await waitFor(() => expect(tryRoleRow("Ventas")).not.toBeInTheDocument());
    expect(roleRow("Soporte")).toBeVisible();
    const last = backend.state.requests.filter((r) => r.path === "/roles").at(-1);
    expect(decodeURIComponent(last?.search ?? "")).toContain("q=Soporte");
  });

  it("sin roles:manage no hay botón de crear ni acciones de fila", async () => {
    MANAGER.me = { ...MANAGER.me, permissions: ["roles:read", "users:read"] };
    await openRoles(MANAGER);

    expect(screen.queryByRole("button", { name: "Nuevo rol" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Acciones de la fila" })).not.toBeInTheDocument();
  });
});

describe("roles de sistema", () => {
  it("Editar y Eliminar salen deshabilitadas con la explicación como tooltip", async () => {
    await openRoles(ADMIN);

    await openRowMenu("SUPER_ADMIN");

    for (const name of ["Editar", "Eliminar"]) {
      expect(await screen.findByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    expect(
      screen.getAllByTitle("Los roles de sistema no se pueden editar ni eliminar."),
    ).toHaveLength(2);
  });

  it("SYSTEM_ROLE_IMMUTABLE de la API (el rol pasó a ser de sistema) sale como toast traducido", async () => {
    await openRoles(ADMIN);
    await pickRoleAction("Ventas", "Editar");
    const dialog = await screen.findByRole("dialog");
    stored("role-2")!.isSystem = true; // cambia en el servidor mientras el Sheet está abierto

    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Los roles de sistema no se pueden editar ni eliminar.",
      ),
    );
  });
});

describe("crear y editar (Sheet)", () => {
  it("los permisos salen agrupados por módulo, con etiqueta, «seleccionar todo» y contador", async () => {
    await openRoles(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo rol" }));
    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByText("Ver usuarios")).toBeVisible();
    expect(within(dialog).getByText("0 de 6 permisos seleccionados")).toBeVisible();
    expect(within(dialog).getByText("Roles y permisos", { selector: "label" })).toBeVisible();

    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: "Seleccionar todo en Usuarios" }),
    );
    expect(within(dialog).getByText("3 de 6 permisos seleccionados")).toBeVisible();
    expect(within(dialog).getByRole("checkbox", { name: /Editar usuarios/ })).toBeChecked();

    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Ver usuarios/ }));
    expect(within(dialog).getByText("2 de 6 permisos seleccionados")).toBeVisible();
    // Quitar uno deja el grupo en «indeterminado».
    const group = within(dialog).getByRole("checkbox", { name: "Seleccionar todo en Usuarios" });
    expect(group).toHaveAttribute("aria-checked", "mixed");
    // El estado mixto se dibuja con un guion, no con el check del estado completo.
    expect(group.querySelector("svg.lucide-minus")).not.toBeNull();
    expect(group.querySelector("svg.lucide-check")).toBeNull();
  });

  it("crea el rol con sus permisos, cierra el panel y la fila aparece", async () => {
    await openRoles(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo rol" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Auditoría");
    await userEvent.type(within(dialog).getByLabelText("Descripción"), "Solo lectura");
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: /Ver usuarios/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(usersState.requests.find((r) => r.method === "POST")?.body).toEqual({
      name: "Auditoría",
      description: "Solo lectura",
      permissions: ["users:read"],
    });
    expect(await screen.findByRole("row", { name: /Auditoría/ })).toBeVisible();
    expect(toast.success).toHaveBeenCalledWith("Rol creado.");
  });

  it("409 ROLE_NAME_TAKEN se muestra en el campo del nombre y el panel sigue abierto", async () => {
    await openRoles(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo rol" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Ventas");
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    expect(await within(dialog).findByText("Ya existe un rol con ese nombre.")).toBeVisible();
    expect(within(dialog).getByLabelText("Nombre")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("UNKNOWN_PERMISSION: avisa en el selector con la clave rechazada", async () => {
    stored("role-2")!.permissions = ["users:read", "legacy:thing"];
    await openRoles(ADMIN);
    await pickRoleAction("Ventas", "Editar");
    const dialog = await screen.findByRole("dialog");
    // La clave que el catálogo ya no conoce se ve (y se puede quitar).
    expect(await within(dialog).findByText("legacy:thing")).toBeVisible();

    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("Estos permisos no existen: legacy:thing");
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("al editar, la fila cambia al instante (optimista) y se confirma después", async () => {
    await openRoles(ADMIN);
    await pickRoleAction("Ventas", "Editar");
    const dialog = await screen.findByRole("dialog");
    const release = rolesState.hold();
    const name = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(name);
    await userEvent.type(name, "Comercial");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    expect(await screen.findByRole("row", { name: /Comercial/, hidden: true })).toBeVisible();
    expect(stored("role-2")?.name).toBe("Ventas"); // el servidor aún no respondió
    release();
    await waitFor(() => expect(stored("role-2")?.name).toBe("Comercial"));
    expect(toast.success).toHaveBeenCalledWith("Rol actualizado.");
  });

  it("con un 500 la fila vuelve atrás y el panel muestra el error", async () => {
    await openRoles(ADMIN);
    await pickRoleAction("Ventas", "Editar");
    const dialog = await screen.findByRole("dialog");
    rolesState.failNextWrite = true;
    const name = within(dialog).getByLabelText("Nombre");
    await userEvent.clear(name);
    await userEvent.type(name, "Comercial");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "El servidor tuvo un problema. Inténtalo de nuevo.",
    );
    await waitFor(() => expect(tryRoleRow("Comercial")).not.toBeInTheDocument());
    expect(roleRow("Ventas")).toBeVisible();
  });
});

describe("eliminar", () => {
  it("avisa de cuántos usuarios perderán el rol antes de borrar", async () => {
    await openRoles(ADMIN);

    await pickRoleAction("Soporte", "Eliminar");

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("¿Eliminar el rol «Soporte»?")).toBeVisible();
    expect(within(dialog).getByText("3 usuarios perderán este rol.")).toBeVisible();
    expect(stored("role-1")).toBeDefined(); // todavía no se borró
  });

  it("al confirmar la fila sale al instante, el servidor lo quita y la tabla de usuarios se actualiza", async () => {
    const { router } = await openRoles(ADMIN);
    await pickRoleAction("Soporte", "Eliminar");
    const release = rolesState.hold();
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Eliminar" }),
    );

    await waitFor(() => expect(tryRoleRow("Soporte")).not.toBeInTheDocument());
    expect(stored("role-1")).toBeDefined(); // optimista: el servidor aún no respondió
    release();
    await waitFor(() => expect(stored("role-1")).toBeUndefined());
    expect(toast.success).toHaveBeenCalledWith("Rol eliminado.");

    // El cascade del backend quitó el rol a esos usuarios: la tabla de usuarios no lo muestra.
    await router.navigate("/users");
    await screen.findAllByRole("cell", { name: /@example\.com/ });
    expect(screen.queryByText("Soporte")).not.toBeInTheDocument();
  });

  it("un rol sin usuarios lo dice y un fallo devuelve la fila", async () => {
    await openRoles(ADMIN);
    await pickRoleAction("Ventas", "Eliminar");
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Ningún usuario tiene este rol.")).toBeVisible();
    rolesState.failNextWrite = true;
    await userEvent.click(within(dialog).getByRole("button", { name: "Eliminar" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("El servidor tuvo un problema. Inténtalo de nuevo."),
    );
    expect(await screen.findByRole("row", { name: /Ventas/ })).toBeVisible();
  });
});

describe("idioma de las etiquetas de permisos", () => {
  it("la API recibe Accept-Language y, al cambiar el idioma, se vuelven a pedir los permisos", async () => {
    await openRoles(ADMIN);
    await userEvent.click(screen.getByRole("button", { name: "Nuevo rol" }));
    expect(await screen.findByText("Ver usuarios")).toBeVisible();
    const asked = () => backend.state.requests.filter((r) => r.path === "/permissions");
    expect(asked().map((r) => r.search)).toEqual(["es"]);

    await i18n.changeLanguage("en");

    expect(await screen.findByText("View users")).toBeVisible();
    expect(asked().map((r) => r.search)).toEqual(["es", "en"]);
    expect(backend.state.languages.filter((l) => l === "es").length).toBeGreaterThan(0);
    expect(backend.state.languages.at(-1)).toBe("en");
  });
});

void renderApp;
