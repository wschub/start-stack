import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { RouterProvider } from "react-router";
import { createQueryClient } from "@/app/query-client";
import { createServices } from "@/app/services";
import type { AuthProviderFactory } from "@/features/auth/auth-provider";
import { ServicesProvider } from "@/app/services-context";
import { ThemeProvider } from "@/components/theme-provider";
import { SessionProvider } from "@/features/auth/components/session-provider";
import { i18n } from "@/i18n";
import { createTestRouter } from "@/routes/router";
import { API, backend, type Account } from "./msw/backend";

interface Options {
  /**
   * Abre la aplicación con la sesión de esa cuenta, como al volver a la web con la cookie de una visita
   * anterior (refresh silencioso real contra la API simulada). Sin esta opción, anónimo.
   */
  signedInAs?: Account;
  /** Otro proveedor de identidad en lugar del de la aplicación. */
  createAuth?: AuthProviderFactory;
}

/** Pinta la aplicación entera en una ruta, con los mismos proveedores que main.tsx y la API de MSW. */
export function renderApp(path = "/", options: Options = {}) {
  const services = createServices({ baseUrl: API, createAuth: options.createAuth });
  const router = createTestRouter([path]);
  const queryClient = createQueryClient();

  if (options.signedInAs) backend.signInCookie(options.signedInAs);
  else services.session.getState().clear();

  const view = render(
    <ThemeProvider>
      <I18nextProvider i18n={i18n}>
        <ServicesProvider services={services}>
          <QueryClientProvider client={queryClient}>
            {options.signedInAs ? (
              <SessionProvider>
                <RouterProvider router={router} />
              </SessionProvider>
            ) : (
              <RouterProvider router={router} />
            )}
          </QueryClientProvider>
        </ServicesProvider>
      </I18nextProvider>
    </ThemeProvider>,
  );
  return { router, services, queryClient, ...view };
}
