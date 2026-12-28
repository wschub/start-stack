import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJwtAuthProvider } from "@/features/auth/adapters/jwt-auth-provider";
import { i18n } from "@/i18n";
import { ADMIN, API } from "../msw/backend";
import { server } from "../setup";
import { renderApp } from "../test-utils";

const LINK =
  "https://proyecto.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=secreto-123";
const EMAIL = "nueva@example.com";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});
afterEach(() => vi.restoreAllMocks());

/** `POST /users` de una API donde la contraseña la elige cada persona; apunta lo que recibe. */
function createAnswers(answer: () => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${API}/users`, async ({ request }) => {
      bodies.push(await request.json());
      return answer();
    }),
  );
  return bodies;
}
const created = (extra: object = {}) =>
  HttpResponse.json({ user: { publicId: "u-1", email: EMAIL }, ...extra }, { status: 201 });

/** Abre el alta con un proveedor en el que el administrador no pone la contraseña. */
async function openCreate() {
  userEvent.setup(); // instala el portapapeles simulado
  const view = renderApp("/users", {
    signedInAs: ADMIN,
    createAuth: (options) => ({
      ...createJwtAuthProvider(options),
      capabilities: { resetByCode: false, resetsPasswordItself: true, adminSetsPassword: false },
    }),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Nuevo usuario" }));
  return { ...view, sheet: await screen.findByRole("dialog") };
}

async function createUser(sheet: HTMLElement) {
  await userEvent.type(within(sheet).getByLabelText("Correo electrónico"), EMAIL);
  await userEvent.type(within(sheet).getByLabelText("Nombre"), "Nueva");
  await userEvent.type(within(sheet).getByLabelText("Apellido"), "Persona");
  await userEvent.click(within(sheet).getByRole("button", { name: "Crear" }));
}

const linkDialog = () => screen.findByRole("dialog", { name: "Usuario creado" });

describe("alta cuando cada persona elige su contraseña", () => {
  it("no pide ni envía contraseña, ni avisa de un cambio obligatorio", async () => {
    const bodies = createAnswers(() => created());
    const { sheet } = await openCreate();

    expect(within(sheet).queryByLabelText("Contraseña inicial")).not.toBeInTheDocument();
    expect(within(sheet).getByRole("note")).toHaveTextContent("elegirá su contraseña");
    expect(sheet).not.toHaveTextContent("deberá cambiar su contraseña");
    await createUser(sheet);

    await linkDialog();
    expect(bodies).toEqual([
      { email: EMAIL, firstName: "Nueva", lastName: "Persona", roleIds: [] },
    ]);
  });

  it("con enlace (superadministrador): se enseña y se puede copiar", async () => {
    createAnswers(() => created({ passwordResetLink: LINK }));
    const { sheet } = await openCreate();
    await createUser(sheet);

    const dialog = await linkDialog();
    expect(within(dialog).getByLabelText("Enlace para elegir la contraseña")).toHaveValue(LINK);
    expect(dialog).toHaveTextContent(/caduca.*¿Olvidaste tu contraseña\?/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Copiar enlace" }));

    expect(await within(dialog).findByRole("status")).toHaveTextContent("Enlace copiado");
    await expect(navigator.clipboard.readText()).resolves.toBe(LINK);
  });

  it("si el navegador no deja copiar, lo dice y el enlace sigue a la vista", async () => {
    createAnswers(() => created({ passwordResetLink: LINK }));
    const { sheet } = await openCreate();
    await createUser(sheet);
    const dialog = await linkDialog();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denegado"));

    await userEvent.click(within(dialog).getByRole("button", { name: "Copiar enlace" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("a mano");
    expect(within(dialog).getByDisplayValue(LINK)).toBeVisible();
  });

  it("sin enlace (otro administrador): dice cómo entrará la persona", async () => {
    createAnswers(() => created());
    const { sheet } = await openCreate();
    await createUser(sheet);

    const dialog = await linkDialog();
    expect(dialog).toHaveTextContent("¿Olvidaste tu contraseña?");
    expect(within(dialog).queryByRole("button", { name: "Copiar enlace" })).toBeNull();
  });

  it("el enlace no llega a la caché, al almacenamiento, a la URL ni a la consola", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    createAnswers(() => created({ passwordResetLink: LINK }));
    const { sheet, queryClient, router } = await openCreate();
    await createUser(sheet);
    await linkDialog();

    const mutations = queryClient.getMutationCache().getAll();
    expect(mutations).not.toHaveLength(0);
    const cached = JSON.stringify([
      mutations.map((mutation) => mutation.state),
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.state),
    ]);
    expect(cached).toContain(EMAIL);
    for (const place of [
      cached,
      JSON.stringify({ ...localStorage }),
      JSON.stringify({ ...sessionStorage }),
      JSON.stringify(router.state.location),
      JSON.stringify(logs.map((log) => log.mock.calls.map((call) => call.map(String)))),
    ]) {
      expect(place).not.toContain("secreto-123");
    }
  });

  it("al cerrar se descarta: ni en la página ni en el alta siguiente", async () => {
    createAnswers(() => created({ passwordResetLink: LINK }));
    const { sheet } = await openCreate();
    await createUser(sheet);
    const dialog = await linkDialog();

    await userEvent.click(within(dialog).getByRole("button", { name: "Hecho" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByDisplayValue(LINK)).not.toBeInTheDocument();

    createAnswers(() => created());
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    await createUser(await screen.findByRole("dialog"));

    await linkDialog();
    expect(screen.queryByDisplayValue(LINK)).not.toBeInTheDocument();
  });

  it("un correo con cuenta en el proveedor se marca en su campo", async () => {
    createAnswers(() =>
      HttpResponse.json({ status: 409, code: "IDENTITY_EMAIL_ALREADY_EXISTS" }, { status: 409 }),
    );
    const { sheet } = await openCreate();
    await createUser(sheet);

    expect(await within(sheet).findByText(/ya tiene una cuenta/)).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Correo electrónico")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
