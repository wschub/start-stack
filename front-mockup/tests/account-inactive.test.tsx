import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, API, backend } from "./msw/backend";
import { server } from "./setup";
import { renderApp } from "./test-utils";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});
afterEach(() => vi.useRealTimers());

async function openDashboard() {
  const app = renderApp("/", { signedInAs: ADMIN });
  await screen.findByRole("heading", { name: "Panel" });
  return app;
}

/** Pasan más de 5 s y la ventana recupera el foco: se relee /auth/me. */
function comeBackLater() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 10_000);
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
}

describe("cuenta desactivada con la aplicación abierta", () => {
  it("al recuperar el foco se cierra la sesión y vuelve al login", async () => {
    const { router, services } = await openDashboard();

    backend.deactivate(ADMIN);
    comeBackLater();

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(services.session.getState().status).toBe("anonymous");
  });

  it("al pedir datos, el 403 cierra la sesión y vuelve al login", async () => {
    const { router } = await openDashboard();

    backend.deactivate(ADMIN);
    await userEvent.click(screen.getByRole("link", { name: "Usuarios" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("un fallo pasajero al releer /auth/me no cierra la sesión", async () => {
    const { router, services } = await openDashboard();
    let failed = 0;
    server.use(
      http.get(`${API}/auth/me`, () => {
        failed++;
        return HttpResponse.json({ code: "INTERNAL_ERROR" }, { status: 500 });
      }),
    );

    comeBackLater();

    await waitFor(() => expect(failed).toBeGreaterThan(0));
    expect(services.session.getState().status).toBe("authenticated");
    expect(router.state.location.pathname).toBe("/");
  });
});
