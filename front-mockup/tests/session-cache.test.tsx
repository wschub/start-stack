import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { AUTH_CONFIG_KEY, useAuthConfig } from "@/app/auth-config";
import { createQueryClient } from "@/app/query-client";
import { createServices, type Services } from "@/app/services";
import { ServicesProvider } from "@/app/services-context";
import { SessionProvider } from "@/features/auth/components/session-provider";
import { API, ADMIN, backend } from "./msw/backend";
import { server } from "./setup";

/** Lo que pasa con la caché de datos cuando no hay sesión. Con el `SessionProvider` real, como main.tsx. */
function RegistrationState() {
  const { config } = useAuthConfig();
  return <p>{config.publicRegistration ? "registro abierto" : "solo login"}</p>;
}

function renderWithSession(services: Services, client: QueryClient) {
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={client}>
        <SessionProvider>
          <RegistrationState />
        </SessionProvider>
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

describe("caché al quedar sin sesión", () => {
  // La carrera que dejaba el login sin «¿Olvidaste tu contraseña?» ni «Crea una».
  it("no pierde la configuración pública que aún está en camino", async () => {
    server.use(
      http.get(`${API}/auth/config`, async () => {
        await delay(50);
        return HttpResponse.json({ ...backend.state.config });
      }),
    );
    const services = createServices({ baseUrl: API });
    services.session.getState().clear();

    renderWithSession(services, createQueryClient());

    expect(await screen.findByText("registro abierto")).toBeVisible();
  });

  it("al cerrarse la sesión borra los datos privados y conserva la configuración pública", async () => {
    const services = createServices({ baseUrl: API });
    services.session.getState().setSession(ADMIN.me);
    backend.signInCookie(ADMIN);
    const client = createQueryClient();
    client.setQueryData(["users", "list"], ["privado"]);
    renderWithSession(services, client);
    await screen.findByText("registro abierto");

    act(() => services.session.getState().clear());

    expect(client.getQueryData(["users", "list"])).toBeUndefined();
    expect(client.getQueryData(AUTH_CONFIG_KEY)).toMatchObject({ publicRegistration: true });
  });
});
