import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createServices } from "@/app/services";
import { useChangeUserStatus } from "@/features/users/hooks/use-user-mutations";
import { useUser } from "@/features/users/hooks/use-user-queries";
import { i18n } from "@/i18n";
import { renderAt } from "../data-table/harness";
import { ADMIN, API, usersState } from "../msw/backend";
import {
  openUsers,
  pickRowAction,
  rowOf,
  statusOf,
  tryRowOf,
  userListRequests,
  waitForStatus,
} from "./helpers";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("es");
});

const ana = "user2@example.com";
const stored = (id: string) => usersState.items.find((user) => user.publicId === id);

describe("activar/desactivar desde la fila (optimista)", () => {
  it("la fila cambia al instante, antes de que conteste el servidor, y luego se confirma", async () => {
    const release = usersState.hold();
    await openUsers(ADMIN);

    await pickRowAction(ana, "Desactivar");

    await waitForStatus(ana, "Inactivo");
    expect(stored("user-2")?.status).toBe("ACTIVE"); // el servidor aún no ha respondido
    release();
    await waitFor(() => expect(stored("user-2")?.status).toBe("INACTIVE"));
    expect(toast.success).toHaveBeenCalledWith("Usuario desactivado.");
    expect(statusOf(ana)).toBe("Inactivo");
  });

  it("con un 500 vuelve atrás y avisa con un mensaje claro", async () => {
    const release = usersState.hold();
    usersState.failStatusFor.add("user-2");
    await openUsers(ADMIN);

    await pickRowAction(ana, "Desactivar");

    await waitForStatus(ana, "Inactivo"); // optimista
    release();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("El servidor tuvo un problema. Inténtalo de nuevo."),
    );
    await waitForStatus(ana, "Activo"); // rollback
  });

  it("con el filtro de estado activo, la fila sale de la lista tras el refetch", async () => {
    await openUsers(ADMIN, "/users?filter[status]=ACTIVE");
    expect(screen.getByText("5 en total")).toBeInTheDocument();

    await pickRowAction(ana, "Desactivar");

    await waitFor(() => expect(tryRowOf(ana)).toBeNull());
    expect(screen.getByText("4 en total")).toBeInTheDocument();
  });

  it("sin recargar la página: no se vuelve a pedir nada que no sea el refetch de la lista", async () => {
    await openUsers(ADMIN);
    const before = userListRequests().length;

    await pickRowAction(ana, "Desactivar");
    await waitFor(() => expect(stored("user-2")?.status).toBe("INACTIVE"));

    await waitFor(() => expect(userListRequests().length).toBe(before + 1));
  });
});

describe("el Sheet de edición y la tabla comparten caché", () => {
  async function openEdit(email = ana) {
    await pickRowAction(email, "Editar");
    return screen.findByRole("dialog");
  }

  it("cambiar el estado en el Sheet cambia la fila sin recargar", async () => {
    const release = usersState.hold();
    await openUsers(ADMIN);
    const dialog = await openEdit();
    expect(within(dialog).getByText("Editar usuario", { selector: "h2" })).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("switch", { name: "Cuenta activa" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitForStatus(ana, "Inactivo");
    expect(stored("user-2")?.status).toBe("ACTIVE");
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(stored("user-2")?.status).toBe("INACTIVE");
  });

  it("con un 500 la fila vuelve a su estado y el Sheet sigue abierto con el error", async () => {
    usersState.failStatusFor.add("user-2");
    const release = usersState.hold();
    await openUsers(ADMIN);
    const dialog = await openEdit();

    await userEvent.click(within(dialog).getByRole("switch", { name: "Cuenta activa" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitForStatus(ana, "Inactivo"); // optimista, antes de que el servidor responda
    release();

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "El servidor tuvo un problema.",
    );
    await waitForStatus(ana, "Activo");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("editar nombre y apellido: la fila se actualiza al instante y se guarda con PATCH /users/:id", async () => {
    const release = usersState.hold();
    await openUsers(ADMIN);
    const dialog = await openEdit();
    const first = within(dialog).getByLabelText("Nombre");

    await userEvent.clear(first);
    await userEvent.type(first, "Beatriz");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(within(rowOf(ana)).getByText("Beatriz Apellido2")).toBeInTheDocument(),
    );
    expect(stored("user-2")?.firstName).toBe("Nombre2");
    release();
    await waitFor(() => expect(stored("user-2")?.firstName).toBe("Beatriz"));
    expect(usersState.requests.find((r) => r.path === "/users/user-2")?.body).toEqual({
      firstName: "Beatriz",
      lastName: "Apellido2",
    });
  });

  it("si falla la edición del perfil (500) la fila vuelve atrás y sale el aviso", async () => {
    usersState.failNextUpdate = true;
    await openUsers(ADMIN);
    const dialog = await openEdit();
    const first = within(dialog).getByLabelText("Nombre");

    await userEvent.clear(first);
    await userEvent.type(first, "Beatriz");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("El servidor tuvo un problema. Inténtalo de nuevo."),
    );
    expect(within(rowOf(ana)).getByText("Nombre2 Apellido2")).toBeInTheDocument();
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
  });

  it("el correo no se puede editar", async () => {
    await openUsers(ADMIN);
    const dialog = await openEdit();

    expect(within(dialog).getByLabelText("Correo electrónico")).toBeDisabled();
    expect(within(dialog).getByText("El correo no se puede cambiar.")).toBeInTheDocument();
  });

  it("sin cambios, guardar solo cierra: no hay ninguna petición de escritura", async () => {
    await openUsers(ADMIN);
    const dialog = await openEdit();

    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(usersState.requests).toEqual([]);
  });
});

describe("alta de usuarios", () => {
  async function openCreate() {
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    return screen.findByRole("dialog");
  }
  async function fill(dialog: HTMLElement, values: { email: string; password?: string }) {
    await userEvent.type(within(dialog).getByLabelText("Correo electrónico"), values.email);
    await userEvent.type(within(dialog).getByLabelText("Nombre"), "Nueva");
    await userEvent.type(within(dialog).getByLabelText("Apellido"), "Persona");
    await userEvent.type(
      within(dialog).getByLabelText("Contraseña inicial"),
      values.password ?? "una-clave-larga-1",
    );
  }

  it("crea el usuario con sus roles (roleIds), cierra el panel y la fila aparece", async () => {
    await openUsers(ADMIN);
    const dialog = await openCreate();
    expect(within(dialog).getByText("Nuevo usuario", { selector: "h2" })).toBeInTheDocument();

    await fill(dialog, { email: "nueva@example.com" });
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: "Ventas" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(usersState.requests.find((r) => r.method === "POST")?.body).toMatchObject({
      email: "nueva@example.com",
      roleIds: ["role-2"],
    });
    expect(await screen.findByText("nueva@example.com")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Usuario creado.");
    expect(screen.getByText("8 en total")).toBeInTheDocument();
  });

  it("409 (correo duplicado) se muestra en el campo del correo y el panel sigue abierto", async () => {
    await openUsers(ADMIN);
    const dialog = await openCreate();

    await fill(dialog, { email: ana });
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    const message = await within(dialog).findByText(
      "Ya existe una cuenta con ese correo electrónico.",
    );
    expect(message).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Correo electrónico")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("valida en el formulario: correo, contraseña de 12+ caracteres y campos obligatorios", async () => {
    await openUsers(ADMIN);
    const dialog = await openCreate();

    await userEvent.type(within(dialog).getByLabelText("Correo electrónico"), "no-es-un-correo");
    await userEvent.type(within(dialog).getByLabelText("Contraseña inicial"), "corta");
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear" }));

    expect(await within(dialog).findByText("Escribe un correo válido.")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Entre 12 y 128 caracteres.", { selector: "p[id$=message]" }),
    ).toBeInTheDocument();
    expect(within(dialog).getAllByText("Este campo es obligatorio.")).toHaveLength(2);
    expect(usersState.requests).toEqual([]);
  });
});

describe("salvaguardas", () => {
  it("no puedes desactivarte a ti mismo: la acción está deshabilitada en tu fila", async () => {
    await openUsers(ADMIN);

    await userEvent.click(
      within(rowOf("admin@example.com")).getByRole("button", { name: "Acciones de la fila" }),
    );

    expect(await screen.findByRole("menuitem", { name: "Desactivar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("en tu propio Sheet el interruptor de estado está deshabilitado y lo explica", async () => {
    await openUsers(ADMIN);

    await pickRowAction("admin@example.com", "Editar");
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("switch", { name: "Cuenta activa" })).toBeDisabled();
    expect(within(dialog).getByText("No puedes desactivar tu propia cuenta.")).toBeInTheDocument();
  });

  it("la API protege al último superadministrador activo: aviso claro y la fila vuelve atrás", async () => {
    usersState.items[0]!.roles = []; // el administrador de la sesión deja de serlo en la tabla…
    usersState.items.push({
      ...usersState.items[1]!,
      publicId: "user-8",
      email: "root@example.com",
      roles: ["SUPER_ADMIN"],
    });
    await openUsers(ADMIN);

    await pickRowAction("root@example.com", "Desactivar");

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Siempre tiene que haber al menos un superadministrador activo.",
      ),
    );
    await waitForStatus("root@example.com", "Activo");
  });

  it("un administrador sin ser superadministrador no puede tocar a un superadministrador", async () => {
    const delegated = { ...ADMIN, me: { ...ADMIN.me, roles: ["Soporte"] } };
    usersState.items.push({
      ...usersState.items[1]!,
      publicId: "user-8",
      email: "root@example.com",
      roles: ["SUPER_ADMIN"],
    });
    // La sesión de pruebas se obtiene con la cuenta ADMIN; aquí solo cambian los roles que la UI conoce.
    const { services } = await openUsers(ADMIN);
    services.session.getState().setSession(delegated.me);

    await userEvent.click(
      await within(await screen.findByRole("row", { name: /root@example\.com/ })).findByRole(
        "button",
        { name: "Acciones de la fila" },
      ),
    );

    expect(await screen.findByRole("menuitem", { name: "Desactivar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("acciones masivas (Promise.allSettled)", () => {
  async function select(...emails: string[]) {
    for (const email of emails) {
      await userEvent.click(
        within(rowOf(email)).getByRole("checkbox", { name: "Seleccionar fila" }),
      );
    }
  }

  it("activar varios: todos bien → un aviso de éxito y la selección se limpia", async () => {
    await openUsers(ADMIN);
    await select("user6@example.com", "user7@example.com");

    await userEvent.click(await screen.findByRole("button", { name: "Activar seleccionados" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 usuarios actualizados."));
    await waitForStatus("user6@example.com", "Activo");
    await waitForStatus("user7@example.com", "Activo");
    expect(screen.queryByText(/seleccionadas/)).not.toBeInTheDocument();
  });

  it("si uno falla, los demás se aplican: resumen de éxitos y fallos y el fallido vuelve atrás", async () => {
    usersState.failStatusFor.add("user-7");
    await openUsers(ADMIN);
    await select("user6@example.com", "user7@example.com");

    await userEvent.click(await screen.findByRole("button", { name: "Activar seleccionados" }));

    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("1 actualizados, 1 con error."));
    await waitForStatus("user6@example.com", "Activo");
    await waitForStatus("user7@example.com", "Inactivo");
    expect(stored("user-6")?.status).toBe("ACTIVE");
    expect(stored("user-7")?.status).toBe("INACTIVE");
    expect(screen.queryByText(/seleccionadas/)).not.toBeInTheDocument();
  });

  it("si fallan todos, un solo aviso de error", async () => {
    usersState.failStatusFor.add("user-6").add("user-7");
    await openUsers(ADMIN);
    await select("user6@example.com", "user7@example.com");

    await userEvent.click(await screen.findByRole("button", { name: "Activar seleccionados" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("No se pudo actualizar ninguno de los 2 usuarios."),
    );
  });

  it("desactivar en masa se deshabilita si la selección te incluye a ti", async () => {
    await openUsers(ADMIN);

    await select("admin@example.com", ana);

    const deactivate = await screen.findByRole("button", { name: "Desactivar seleccionados" });
    expect(deactivate).toBeDisabled();
    expect(deactivate).toHaveAttribute(
      "title",
      "No puedes desactivar tu propia cuenta ni la de un superadministrador",
    );
    expect(screen.getByRole("button", { name: "Activar seleccionados" })).toBeEnabled();
  });
});

describe("el detalle (['users','detail',id]) también se actualiza", () => {
  function Probe() {
    const user = useUser("user-2");
    const mutation = useChangeUserStatus();
    return (
      <>
        <span data-testid="detail">{user.data?.status ?? "…"}</span>
        <button onClick={() => mutation.mutate({ id: "user-2", status: "INACTIVE" })}>
          cambiar
        </button>
      </>
    );
  }

  async function probe() {
    const services = createServices({ baseUrl: API });
    await services.auth.login({ email: ADMIN.email, password: ADMIN.password });
    renderAt(<Probe />, "/", services);
    await waitFor(() => expect(screen.getByTestId("detail")).toHaveTextContent(/^ACTIVE$/));
  }

  it("cambia de forma optimista y se confirma", async () => {
    await probe();
    const release = usersState.hold();

    await userEvent.click(screen.getByRole("button", { name: "cambiar" }));

    await waitFor(() => expect(screen.getByTestId("detail")).toHaveTextContent("INACTIVE"));
    expect(stored("user-2")?.status).toBe("ACTIVE");
    release();
    await waitFor(() => expect(stored("user-2")?.status).toBe("INACTIVE"));
  });

  it("con error vuelve a su valor", async () => {
    usersState.failStatusFor.add("user-2");
    await probe();
    const release = usersState.hold();

    await userEvent.click(screen.getByRole("button", { name: "cambiar" }));

    await waitFor(() => expect(screen.getByTestId("detail")).toHaveTextContent("INACTIVE"));
    release();
    await waitFor(() => expect(screen.getByTestId("detail")).toHaveTextContent(/^ACTIVE$/));
  });
});
