import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { RouterProvider, createMemoryRouter } from "react-router";
import { createQueryClient } from "@/app/query-client";
import { createServices } from "@/app/services";
import { ServicesProvider } from "@/app/services-context";
import { i18n } from "@/i18n";
import { API } from "../msw/backend";

/** Pinta un componente suelto con router (la tabla guarda su estado en la URL), API simulada y i18n. */
export function renderAt(
  element: ReactNode,
  url = "/",
  services = createServices({ baseUrl: API }),
) {
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: [url] });
  const queryClient = createQueryClient();
  const view = render(
    <I18nextProvider i18n={i18n}>
      <ServicesProvider services={services}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ServicesProvider>
    </I18nextProvider>,
  );
  const search = () => decodeURIComponent(router.state.location.search.replace(/\+/g, " "));
  return { router, search, queryClient, ...view };
}
