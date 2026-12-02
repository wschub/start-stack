import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import {
  ADMIN,
  backend,
  MANAGER,
  NOBODY,
  rolesState,
  SETTINGS_READER,
  settingsState,
} from "../msw/backend";
import { renderApp } from "../test-utils";
import { inRow, openSettings } from "./helpers";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("es");
});

const REGISTRATION = /Registro público/;
const ROLE = /Rol por defecto/;
const writes = () => settingsState.writes;

describe("página de ajustes", () => {
  it("muestra nombre con descripción, valor, origen, grupo y última modificación", async () => {
    await openSettings(ADMIN);

    const row = inRow(REGISTRATION);
    expect(row.getByText("Cualquier persona puede crear su cuenta.")).toBeVisible();
    expect(row.getByRole("switch", { name: "Registro público" })).not.toBeChecked();
    expect(row.getByText("Por defecto")).toBeVisible();
    expect(row.getByText("Registro", { exact: true })).toBeVisible();
    expect(row.getByText("Sin cambios")).toBeVisible();
  });

  it("el origen refleja .env como valor inicial y la BD cuando alguien lo cambia", async () => {
    settingsState.env = { public_registration: true };
    await openSettings(ADMIN);
    expect(inRow(REGISTRATION).getByText("Entorno")).toBeVisible();
    expect(inRow(REGISTRATION).getByRole("switch")).toBeChecked();
  });

  it("las etiquetas siguen el idioma y se vuelven a pedir al cambiarlo", async () => {
    await openSettings(ADMIN);
    await i18n.changeLanguage("en");

    expect(await screen.findByText("Public registration")).toBeVisible();
    expect(
      backend.state.requests.filter((r) => r.path === "/settings").map((r) => r.search),
    ).toEqual(["es", "en"]);
  });
});

describe("interruptor (boolean)", () => {
  it("activar el registro público pide confirmación: «cualquier persona podrá crear una cuenta»", async () => {
    await openSettings(ADMIN);

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Cualquier persona podrá crear una cuenta/)).toBeVisible();
    expect(writes()).toEqual([]); // nada se envió todavía

    await userEvent.click(within(dialog).getByRole("button", { name: "Abrir registro" }));

    await waitFor(() => expect(settingsState.db.get("public_registration")?.value).toBe(true));
    expect(inRow(REGISTRATION).getByText("Aplicación")).toBeVisible();
    expect(inRow(REGISTRATION).getByText("por admin@example.com")).toBeVisible();
  });

  it("cancelar la confirmación no cambia nada", async () => {
    await openSettings(ADMIN);
    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));

    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }),
    );

    expect(writes()).toEqual([]);
    expect(inRow(REGISTRATION).getByRole("switch")).not.toBeChecked();
  });

  it("desactivarlo no pide confirmación: guarda al instante", async () => {
    settingsState.env = { public_registration: true };
    await openSettings(ADMIN);

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));

    await waitFor(() => expect(settingsState.db.get("public_registration")?.value).toBe(false));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("si el servidor falla, el interruptor vuelve atrás", async () => {
    settingsState.env = { public_registration: true };
    settingsState.failNextWrite = true;
    await openSettings(ADMIN);

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));

    expect(
      await within(await screen.findByRole("row", { name: REGISTRATION, hidden: true })).findByRole(
        "alert",
      ),
    ).toHaveTextContent("El servidor tuvo un problema. Inténtalo de nuevo.");
    await waitFor(() => expect(inRow(REGISTRATION).getByRole("switch")).toBeChecked());
  });
});

describe("restablecer", () => {
  it("solo aparece con origen «Aplicación»; confirma y vuelve al valor de entorno", async () => {
    settingsState.env = { public_registration: true };
    settingsState.db.set("public_registration", {
      value: false,
      updatedAt: "2026-12-01T10:00:00.000Z",
      updatedBy: { publicId: "user-1", email: "admin@example.com" },
    });
    await openSettings(ADMIN);
    expect(inRow(ROLE).queryByRole("button", { name: "Restablecer" })).not.toBeInTheDocument();

    await userEvent.click(inRow(REGISTRATION).getByRole("button", { name: "Restablecer" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Volverá al valor de entorno/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole("button", { name: "Restablecer" }));

    await waitFor(() => expect(settingsState.db.has("public_registration")).toBe(false));
    expect(inRow(REGISTRATION).getByText("Entorno")).toBeVisible();
    expect(inRow(REGISTRATION).getByRole("switch")).toBeChecked();
  });
});

describe("rol por defecto", () => {
  const makeRole = (name: string, permissions: string[], isSystem = false) => {
    rolesState.items.push({
      publicId: `role-x-${name}`,
      name,
      description: null,
      isSystem,
      permissions,
      userCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    return `role-x-${name}`;
  };

  it("ofrece «Ninguno» y solo los roles que ya se sabe que valen (no de sistema, solo lectura)", async () => {
    makeRole("Lector", ["users:read"]);
    makeRole("Editor", ["users:update"]);
    await openSettings(ADMIN);

    await userEvent.click(inRow(ROLE).getByRole("combobox"));

    expect(await screen.findByRole("option", { name: "Ninguno" })).toBeVisible();
    expect(screen.getByRole("option", { name: "Lector" })).toBeVisible();
    expect(screen.queryByRole("option", { name: "Editor" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "SUPER_ADMIN" })).not.toBeInTheDocument();
  });

  it("elegir un rol lo guarda con su id y muestra su nombre; «Ninguno» guarda null", async () => {
    const id = makeRole("Lector", ["users:read"]);
    await openSettings(ADMIN);

    await userEvent.click(inRow(ROLE).getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Lector" }));

    await waitFor(() => expect(settingsState.db.get("default_registration_role")?.value).toBe(id));
    expect(inRow(ROLE).getByRole("combobox")).toHaveTextContent("Lector");

    await userEvent.click(inRow(ROLE).getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Ninguno" }));
    await waitFor(() =>
      expect(settingsState.db.get("default_registration_role")?.value).toBeNull(),
    );
  });

  it("un rol que la API rechaza (lo hicieron editable entre medias) sale traducido en el control", async () => {
    makeRole("Lector", ["users:read"]);
    await openSettings(ADMIN);
    // El rol cambia en el servidor después de cargar las opciones.
    rolesState.items.find((role) => role.name === "Lector")!.permissions = [
      "users:read",
      "users:update",
    ];

    await userEvent.click(inRow(ROLE).getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Lector" }));

    expect(await inRow(ROLE).findByRole("alert")).toHaveTextContent(
      "El rol solo puede tener permisos de lectura (*:read).",
    );
    await waitFor(() => expect(inRow(ROLE).getByRole("combobox")).toHaveTextContent("Ninguno"));
    expect(screen.queryByText("ROLE_NOT_READ_ONLY")).not.toBeInTheDocument();
  });

  it("avisa en la fila si el rol guardado ya no existe o dejó de ser de solo lectura", async () => {
    const id = makeRole("Lector", ["users:read"]);
    settingsState.db.set("default_registration_role", {
      value: id,
      updatedAt: "2026-12-01T10:00:00.000Z",
      updatedBy: null,
    });
    rolesState.items.find((role) => role.publicId === id)!.permissions = ["users:update"];
    await openSettings(ADMIN);
    expect(await inRow(ROLE).findByRole("status")).toHaveTextContent(
      "El rol elegido ya no es de solo lectura: las cuentas nuevas se crean sin rol.",
    );

    settingsState.db.set("default_registration_role", {
      value: "role-borrado",
      updatedAt: "2026-12-01T10:00:00.000Z",
      updatedBy: null,
    });
    renderApp("/settings", { signedInAs: ADMIN });
    expect(await screen.findByText(/El rol elegido ya no existe/)).toBeVisible();
  });
});

describe("permisos", () => {
  it("con settings:read sin settings:manage los valores son de solo lectura", async () => {
    await openSettings(SETTINGS_READER);

    expect(inRow(REGISTRATION).queryByRole("switch")).not.toBeInTheDocument();
    expect(
      inRow(REGISTRATION).getByTestId("setting-readonly-public_registration"),
    ).toHaveTextContent("No");
    expect(
      inRow(REGISTRATION).queryByRole("button", { name: "Restablecer" }),
    ).not.toBeInTheDocument();
  });

  it("con settings:manage pero sin roles:read, el rol por defecto es de solo lectura con su nombre", async () => {
    const id = "role-1";
    settingsState.db.set("default_registration_role", {
      value: id,
      updatedAt: "2026-12-01T10:00:00.000Z",
      updatedBy: null,
    });
    MANAGER.me = { ...MANAGER.me, permissions: ["settings:read", "settings:manage"] };
    await openSettings(MANAGER);

    expect(inRow(REGISTRATION).getByRole("switch")).toBeVisible(); // sí puede cambiar el registro
    expect(inRow(ROLE).queryByRole("combobox")).not.toBeInTheDocument();
    expect(inRow(ROLE).getByTestId("setting-readonly-default_registration_role")).toHaveTextContent(
      "Soporte",
    );
  });

  it("sin settings:read el menú no muestra «Ajustes» y /settings lleva a /403", async () => {
    const { router } = renderApp("/settings", { signedInAs: NOBODY });

    await waitFor(() => expect(router.state.location.pathname).toBe("/403"));
    expect(screen.queryByRole("link", { name: "Ajustes" })).not.toBeInTheDocument();
  });

  it("con settings:read el menú muestra «Ajustes»", async () => {
    renderApp("/", { signedInAs: SETTINGS_READER });

    expect(await screen.findByRole("link", { name: "Ajustes" })).toBeVisible();
  });
});

describe("registro público y /auth/config", () => {
  it("al abrir el registro se invalida /auth/config: «Crea una» aparece en el login sin recargar", async () => {
    backend.state.config = { ...backend.state.config, publicRegistration: false };
    // /profile ya leyó /auth/config (registro cerrado) y lo tiene en caché.
    const { router, services } = renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByText("Tus datos");
    await router.navigate("/settings");
    await screen.findByText("Registro público");

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Abrir registro",
      }),
    );
    await waitFor(() => expect(settingsState.db.get("public_registration")?.value).toBe(true));

    services.session.getState().clear();
    await router.navigate("/login");
    // Sin la invalidación, la caché (válida 5 s) seguiría diciendo «cerrado» y el enlace no estaría.
    expect(await screen.findByRole("link", { name: "Crea una" })).toBeVisible();
  });

  it("al cerrarlo, desaparece de /auth/config sin recargar", async () => {
    settingsState.env = { public_registration: true };
    backend.state.config = { ...backend.state.config, publicRegistration: true };
    const { router, services } = renderApp("/profile", { signedInAs: ADMIN });
    await screen.findByText("Tus datos");
    await router.navigate("/settings");
    await screen.findByText("Registro público");

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));
    await waitFor(() => expect(settingsState.db.get("public_registration")?.value).toBe(false));

    services.session.getState().clear();
    await router.navigate("/login");
    await screen.findByRole("button", { name: "Entrar" });
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Crea una" })).not.toBeInTheDocument(),
    );
  });
});

void toast;

describe("controles por tipo", () => {
  beforeEach(() => {
    settingsState.demo = true;
  });
  const EMAIL = /Correo de soporte/;
  const PAGE = /Tamaño de página/;
  const COLOR = /Modo de color/;

  it("string: se edita con un botón «Guardar» y NO guarda en cada tecla", async () => {
    await openSettings(ADMIN);
    const input = inRow(EMAIL).getByRole("textbox", { name: "Correo de soporte" });
    expect(inRow(EMAIL).getByRole("button", { name: "Guardar" })).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, "nuevo@example.com");

    expect(writes()).toEqual([]); // ninguna petición mientras se escribe
    expect(inRow(EMAIL).getByText("Sin guardar")).toBeVisible();
    await userEvent.click(inRow(EMAIL).getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(settingsState.db.get("support_email")?.value).toBe("nuevo@example.com"),
    );
    expect(writes()).toHaveLength(1);
    await waitFor(() => expect(inRow(EMAIL).queryByText("Sin guardar")).not.toBeInTheDocument());
  });

  it("string: Enter guarda", async () => {
    await openSettings(ADMIN);
    const input = inRow(EMAIL).getByRole("textbox", { name: "Correo de soporte" });

    await userEvent.type(input, "x{Enter}");

    await waitFor(() =>
      expect(settingsState.db.get("support_email")?.value).toBe("ayuda@example.comx"),
    );
  });

  it("number: un valor que la API rechaza sale traducido en el propio control", async () => {
    await openSettings(ADMIN);
    const input = inRow(PAGE).getByRole("spinbutton", { name: "Tamaño de página" });

    await userEvent.clear(input);
    await userEvent.type(input, "500");
    await userEvent.click(inRow(PAGE).getByRole("button", { name: "Guardar" }));

    expect(await inRow(PAGE).findByRole("alert")).toHaveTextContent(
      "El valor no es válido para este ajuste.",
    );
    expect(screen.queryByText("INVALID_SETTING_VALUE")).not.toBeInTheDocument();
    expect(settingsState.db.has("page_size")).toBe(false);
  });

  it("number: un valor válido se envía como número", async () => {
    await openSettings(ADMIN);
    const input = inRow(PAGE).getByRole("spinbutton", { name: "Tamaño de página" });

    await userEvent.clear(input);
    await userEvent.type(input, "50{Enter}");

    await waitFor(() => expect(settingsState.db.get("page_size")?.value).toBe(50));
  });

  it("number vacío: se avisa sin llamar a la API", async () => {
    await openSettings(ADMIN);
    const input = inRow(PAGE).getByRole("spinbutton", { name: "Tamaño de página" });

    await userEvent.clear(input);
    await userEvent.click(inRow(PAGE).getByRole("button", { name: "Guardar" }));

    expect(await inRow(PAGE).findByRole("alert")).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it("enum: un selector con las opciones que da la API", async () => {
    await openSettings(ADMIN);

    await userEvent.click(inRow(COLOR).getByRole("combobox", { name: "Modo de color" }));
    expect(await screen.findByRole("option", { name: "claro" })).toBeVisible();
    await userEvent.click(screen.getByRole("option", { name: "oscuro" }));

    await waitFor(() => expect(settingsState.db.get("color_mode")?.value).toBe("oscuro"));
    expect(inRow(COLOR).getByText("Aplicación")).toBeVisible();
  });

  it("sin settings:manage, string, number y enum se ven como texto", async () => {
    await openSettings(SETTINGS_READER);

    expect(inRow(EMAIL).getByTestId("setting-readonly-support_email")).toHaveTextContent(
      "ayuda@example.com",
    );
    expect(inRow(PAGE).getByTestId("setting-readonly-page_size")).toHaveTextContent("20");
    expect(inRow(COLOR).queryByRole("combobox")).not.toBeInTheDocument();
  });
});

describe("errores y traducciones", () => {
  it("404 SETTING_NOT_FOUND avisa con un toast traducido (nunca el código) y la fila vuelve atrás", async () => {
    const { server } = await import("../setup");
    const { http, HttpResponse } = await import("msw");
    const { API } = await import("../msw/backend");
    server.use(
      http.patch(`${API}/settings/:key`, () =>
        HttpResponse.json(
          { status: 404, code: "SETTING_NOT_FOUND", detail: "x" },
          { status: 404, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    settingsState.env = { public_registration: true };
    await openSettings(ADMIN);

    await userEvent.click(inRow(REGISTRATION).getByRole("switch"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El ajuste ya no existe."));
    await waitFor(() => expect(inRow(REGISTRATION).getByRole("switch")).toBeChecked());
  });

  it("en inglés: textos de la página y de los avisos", async () => {
    await i18n.changeLanguage("en");
    renderApp("/settings", { signedInAs: ADMIN });

    expect(await screen.findByText("Public registration")).toBeVisible();
    expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
    await userEvent.click(screen.getByRole("switch", { name: "Public registration" }));
    expect(await screen.findByText(/Anyone will be able to create an account/)).toBeVisible();
  });

  it("el selector de permisos del Sheet de roles traduce el módulo «settings»", async () => {
    renderApp("/roles", { signedInAs: ADMIN });
    await screen.findByRole("row", { name: /Ventas/ });

    await userEvent.click(screen.getByRole("button", { name: "Nuevo rol" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Ajustes", { selector: "label" })).toBeVisible();
    expect(within(dialog).getByText("Ver los ajustes")).toBeVisible();
  });
});
