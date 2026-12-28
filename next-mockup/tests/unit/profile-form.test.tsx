// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ProfileForm } from "@/features/profile/profile-form";
import { type Call, fakeBrowser, show } from "./screen";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/profile" }));

let calls: Call[];
let answer: () => Response | Promise<Response>;
beforeAll(() => {
  // Radix los usa al abrir una lista, y jsdom no los trae.
  Object.assign(Element.prototype, { hasPointerCapture: () => false, scrollIntoView: () => {} });
});
beforeEach(() => {
  router.refresh.mockReset();
  answer = () => Response.json({ user: {} });
  calls = fakeBrowser(() => answer());
  show(
    <ProfileForm
      email="ana@example.com"
      profile={{ firstName: "Ana", lastName: "Prueba", locale: "es" }}
    />,
  );
});
afterEach(cleanup);

const user = userEvent.setup({ pointerEventsCheck: 0 });
const save = () => screen.getByRole("button", { name: "Guardar cambios" });
async function write(label: string, text: string) {
  await user.clear(screen.getByLabelText(label));
  if (text) await user.type(screen.getByLabelText(label), text);
}

it("viaja solo lo que cambió, y la página se vuelve a leer", async () => {
  expect(save()).toBeDisabled();
  await write("Nombre", "  Anita ");
  await user.click(save());
  expect(await screen.findByRole("status")).toHaveTextContent("Perfil actualizado");
  expect(calls).toEqual([{ method: "PATCH", url: "/api/auth/me", body: { firstName: "Anita" } }]);
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Nombre")).toHaveValue("Anita");
  expect(save()).toBeDisabled();
});

it("el idioma guardado es también el de la interfaz", async () => {
  await user.click(screen.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "English" }));
  await user.click(save());
  expect(await screen.findByRole("button", { name: "Save changes" })).toBeDisabled();
  expect(calls.map(({ body }) => body)).toEqual([{ locale: "en" }]);
});

it("si la API no guarda el idioma, la interfaz tampoco cambia", async () => {
  answer = () => Response.json({ code: "INTERNAL_ERROR" }, { status: 500 });
  await user.click(screen.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "English" }));
  await user.click(save());
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(save()).toBeEnabled();
});

it("si solo sobran espacios no se llama a la API", async () => {
  await write("Nombre", "Ana ");
  await user.click(save());
  expect(await screen.findByRole("status")).toBeInTheDocument();
  expect(calls).toEqual([]);
});

it("un nombre vacío no se envía", async () => {
  await write("Apellido", "");
  await user.click(save());
  await vi.waitFor(() => expect(screen.getByLabelText("Apellido")).toBeInvalid());
  expect(calls).toEqual([]);
});

it.each([
  [
    "la API lo rechaza",
    () =>
      Response.json(
        { code: "VALIDATION_ERROR", errors: [{ field: "firstName", code: "INVALID_FIRST_NAME" }] },
        { status: 400 },
      ),
  ],
  ["no hay conexión", () => Promise.reject(new TypeError("fetch failed"))],
])("si %s, se dice y no se pierde lo escrito", async (_name, failing) => {
  answer = failing;
  await write("Nombre", "Otra");
  await user.click(save());
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  await vi.waitFor(() => expect(save()).toBeEnabled());
  expect(
    screen.queryByRole("alert") ?? document.querySelector('[data-slot="form-message"]'),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Nombre")).toHaveValue("Otra");
  expect(screen.queryByRole("status")).toBeNull();
  expect(router.refresh).not.toHaveBeenCalled();
});
