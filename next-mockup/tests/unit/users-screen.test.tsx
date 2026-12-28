// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PARAMS } from "@/components/data-table/url-state";
import { Toaster } from "@/components/ui/sonner";
import { changeStatusOf } from "@/features/users/change-status";
import { type Actor, UsersScreen } from "@/features/users/components/users-screen";
import type { UserRow } from "@/features/users/users-api";
import { createI18n } from "@/i18n";
import { setBrowserI18n } from "@/i18n/browser";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/users" }));

const row = (n: number, extra: Partial<UserRow> = {}): UserRow => ({
  publicId: `id-${n}`,
  email: `p${n}@example.com`,
  firstName: `Nombre${n}`,
  lastName: "Prueba",
  status: "ACTIVE",
  roles: [],
  createdAt: "2026-01-02T03:04:05.000Z",
  ...extra,
});
const ME = row(0);
const ADMIN: Actor = {
  publicId: ME.publicId,
  isSuperAdmin: true,
  canCreate: true,
  canUpdate: true,
  canAssignRoles: true,
};
const ROLES = [
  { publicId: "rol-1", name: "Lector" },
  { publicId: "rol-2", name: "Editor" },
];
const LINK = "https://demo.example.com/enlace-canary";

let calls: { method?: string; url: string; body: unknown }[] = [];
let answer: (url: string) => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  answer = () => Response.json({ user: {} });
  router.push.mockReset();
  router.refresh.mockReset();
  localStorage.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => {};
      unobserve = () => {};
      disconnect = () => {};
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ method: init.method, url, body: JSON.parse(String(init.body)) });
    return answer(url);
  });
});
afterEach(cleanup);

function show(rows: UserRow[], actor: Partial<Actor> = {}, roles: typeof ROLES | "failed" = ROLES) {
  const i18n = createI18n("es");
  setBrowserI18n(i18n);
  const meta = { page: 1, pageSize: 20, total: rows.length, totalPages: 1 };
  return render(
    <I18nextProvider i18n={i18n}>
      <UsersScreen
        actor={{ ...ADMIN, ...actor }}
        page={{ data: rows, meta }}
        params={DEFAULT_PARAMS}
        roles={roles === "failed" ? undefined : roles}
      />
      <Toaster />
    </I18nextProvider>,
  );
}

const user = userEvent.setup({ pointerEventsCheck: 0 });
const click = (name: string) => user.click(screen.getByRole("button", { name }));

async function openMenu(email: string) {
  const line = screen.getByText(email).closest("tr") as HTMLElement;
  await user.click(within(line).getAllByRole("button").at(-1) as HTMLElement);
}
async function edit(email: string) {
  await openMenu(email);
  await user.click(await screen.findByRole("menuitem", { name: "Editar" }));
  return screen.findByRole("dialog");
}

describe("lo que se ofrece", () => {
  it("sin permisos de escritura, solo la tabla", () => {
    show([row(1)], { canCreate: false, canUpdate: false, canAssignRoles: false });

    expect(screen.getByText("p1@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nuevo usuario" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("nadie se desactiva a sí mismo, ni a un superadministrador sin serlo", async () => {
    show([ME, row(1, { roles: ["SUPER_ADMIN"] })], { isSuperAdmin: false });
    for (const { email } of [ME, row(1)]) {
      await openMenu(email);
      const item = await screen.findByRole("menuitem", { name: "Desactivar" });
      expect(item).toHaveAttribute("aria-disabled", "true");
      await user.keyboard("{Escape}");
    }
    await user.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
    expect(screen.getByRole("button", { name: "Desactivar seleccionados" })).toBeDisabled();
  });

  it("si los roles no se pudieron leer, no se pueden cambiar", async () => {
    show([row(1, { roles: ["Lector"] })], {}, "failed");
    await edit("p1@example.com");
    expect(screen.queryByText("Los cambios de roles se aplican", { exact: false })).toBeNull();
  });
});

describe("editar", () => {
  it("manda solo lo que cambió, y al terminar vuelve a leer la página", async () => {
    show([row(1, { roles: ["Lector"] })]);
    const panel = await edit("p1@example.com");
    await user.click(within(panel).getByRole("checkbox", { name: "Editor" }));
    await click("Guardar");

    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(calls).toEqual([
      { method: "PUT", url: "/api/users/id-1/roles", body: { roleIds: ["rol-1", "rol-2"] } },
    ]);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("un rol que no está en la lista no se pierde sin avisar: no se guarda nada", async () => {
    show([row(1, { roles: ["Antiguo"] })]);
    const panel = await edit("p1@example.com");
    await user.type(within(panel).getByLabelText("Nombre"), "x");
    await user.click(within(panel).getByRole("checkbox", { name: "Editor" }));
    await click("Guardar");

    await within(panel).findByRole("alert");
    expect(calls).toEqual([]);
  });

  it("si falla se explica, no se pierde lo escrito, y la tabla se vuelve a leer al cerrar", async () => {
    answer = () => Response.json({ code: "FORBIDDEN" }, { status: 403 });
    show([row(1)]);
    const panel = await edit("p1@example.com");
    const name = within(panel).getByLabelText("Nombre");
    await user.clear(name);
    await user.type(name, "Otro");
    await click("Guardar");

    await within(panel).findByRole("alert");
    expect(name).toHaveValue("Otro");
    // Sin cambio optimista: la tabla sigue como estaba.
    expect(screen.getByText("Nombre1 Prueba")).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
    await click("Cancelar");
    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });
});

describe("alta", () => {
  async function create() {
    await click("Nuevo usuario");
    const panel = await screen.findByRole("dialog");
    await user.type(within(panel).getByLabelText("Correo electrónico"), "nueva@example.com");
    await user.type(within(panel).getByLabelText("Nombre"), "Nueva");
    await user.type(within(panel).getByLabelText("Apellido"), "Prueba");
    await user.click(within(panel).getByRole("checkbox", { name: "Lector" }));
    await user.click(within(panel).getByRole("button", { name: "Crear" }));
    return panel;
  }

  it("el enlace se ve una vez y desaparece al cerrar; no queda en ningún otro sitio", async () => {
    answer = () => Response.json({ user: {}, passwordResetLink: LINK }, { status: 201 });
    show([ME]);
    await create();

    expect(await screen.findByLabelText("Enlace para elegir la contraseña")).toHaveValue(LINK);
    expect(calls[0]?.body).toEqual({
      email: "nueva@example.com",
      firstName: "Nueva",
      lastName: "Prueba",
      roleIds: ["rol-1"],
    });
    expect(document.body.textContent).not.toContain(LINK);
    expect(window.location.href).not.toContain("canary");
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("canary");
    // Refrescar ahora podría cambiar la página por una de error, y perderlo.
    expect(router.refresh).not.toHaveBeenCalled();

    await click("Hecho");
    expect(document.body.innerHTML).not.toContain("canary");
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("se olvida antes de que el navegador guarde la página para «atrás»", async () => {
    answer = () => Response.json({ user: {}, passwordResetLink: LINK }, { status: 201 });
    show([ME]);
    await create();
    await screen.findByLabelText("Enlace para elegir la contraseña");

    window.dispatchEvent(new Event("pagehide"));
    expect(document.body.innerHTML).not.toContain("canary");
    expect(screen.queryByLabelText("Enlace para elegir la contraseña")).toBeNull();
  });

  it("un correo repetido se dice en su campo", async () => {
    answer = () => Response.json({ code: "EMAIL_ALREADY_EXISTS" }, { status: 409 });
    show([ME]);
    const panel = await create();
    await vi.waitFor(() =>
      expect(within(panel).getByLabelText("Correo electrónico")).toBeInvalid(),
    );
  });

  it("si la API no contesta, no se repite sola", async () => {
    answer = () => Response.json({ code: "API_TIMEOUT" }, { status: 504 });
    show([ME]);
    const panel = await create();
    await within(panel).findByRole("alert");
    expect(calls).toHaveLength(1);
    await user.click(within(panel).getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });
});

describe("acciones masivas", () => {
  it("una petición por persona, cinco a la vez como mucho", async () => {
    let now = 0;
    let most = 0;
    answer = async (url) => {
      most = Math.max(most, (now += 1));
      await new Promise((resolve) => setTimeout(resolve, 5));
      now -= 1;
      return url.includes("id-3")
        ? Response.json({ code: "FORBIDDEN" }, { status: 403 })
        : Response.json({ user: {} });
    };
    const ids = Array.from({ length: 12 }, (_, i) => `id-${i}`);
    const { ok, errors } = await changeStatusOf(ids, "INACTIVE");

    expect([ok, errors.length, calls.length, most]).toEqual([11, 1, 12, 5]);
    expect(new Set(calls.map(({ url }) => url)).size).toBe(12);
  });

  it("resume cuántas fallaron y vuelve a leer la página", async () => {
    answer = (url) =>
      url.includes("id-2")
        ? Response.json({ code: "LAST_SUPER_ADMIN" }, { status: 409 })
        : Response.json({ user: {} });
    show([row(1), row(2), row(3)]);
    await user.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
    await click("Desactivar seleccionados");

    await screen.findByText("2 actualizados, 1 con error.");
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("sin conexión no vuelve a leer: cambiaría la tabla por una página de error", async () => {
    answer = () => Promise.reject(new TypeError("fetch failed"));
    show([row(1), row(2)]);
    await user.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
    await click("Desactivar seleccionados");

    await screen.findByText(/No se pudo actualizar ninguno/);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

it("ordenar cambia la dirección y vuelve a la página 1", async () => {
  show([row(1)]);
  await user.click(screen.getByRole("button", { name: /^Ordenar por Correo/ }));
  expect(router.push).toHaveBeenCalledWith("/users?sort=email%3Aasc", { scroll: false });
});
