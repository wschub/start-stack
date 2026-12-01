import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppHeader } from "./app-header";
import { AppSidebar } from "./app-sidebar";

/** El marco de la aplicación: menú lateral, cabecera y, debajo, la página de la ruta. */
export function AppLayout() {
  const { t } = useTranslation();

  return (
    <TooltipProvider>
      <SidebarProvider>
        <a
          href="#contenido"
          className="bg-background sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("nav.skip")}
        </a>
        <AppSidebar />
        <SidebarInset>
          <AppHeader />
          <main id="contenido" className="flex-1 p-4 md:p-6">
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
