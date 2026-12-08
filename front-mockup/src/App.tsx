import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { RouterProvider } from "react-router";
import { createQueryClient } from "@/app/query-client";
import { createServices, type Services } from "@/app/services";
import { ServicesProvider } from "@/app/services-context";
import { MissingSettings } from "@/components/missing-settings";
import { ThemeProvider } from "@/components/theme-provider";
import { missingSettings } from "@/features/auth/create-auth-provider";
import { SessionProvider } from "@/features/auth/components/session-provider";
import { createAppRouter } from "@/routes/router";

/** Las notificaciones (sonner) no hacen falta para pintar la primera pantalla: se descargan aparte. */
const Toaster = lazy(() =>
  import("@/components/ui/sonner").then((module) => ({ default: module.Toaster })),
);

export function App({ services }: { services?: Services }) {
  // Antes de crear los servicios: sin sus variables, el proveedor de identidad ni siquiera arranca.
  const missing = services ? [] : missingSettings();
  if (missing.length > 0) {
    return (
      <ThemeProvider>
        <MissingSettings names={missing} />
      </ThemeProvider>
    );
  }
  return <Application services={services} />;
}

function Application({ services: given }: { services?: Services }) {
  const [services] = useState(() => given ?? createServices());
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(createAppRouter);

  return (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <RouterProvider router={router} />
          </SessionProvider>
          <Suspense fallback={null}>
            <Toaster richColors />
          </Suspense>
        </QueryClientProvider>
      </ServicesProvider>
    </ThemeProvider>
  );
}
