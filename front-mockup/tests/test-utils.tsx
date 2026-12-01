import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { RouterProvider } from "react-router";
import { ThemeProvider } from "@/components/theme-provider";
import { i18n } from "@/i18n";
import { createTestRouter } from "@/routes/router";

/** Pinta la aplicación entera en una ruta, con los mismos proveedores que main.tsx. */
export function renderApp(path = "/") {
  const router = createTestRouter([path]);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    router,
    ...render(
      <ThemeProvider>
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </I18nextProvider>
      </ThemeProvider>,
    ),
  };
}
