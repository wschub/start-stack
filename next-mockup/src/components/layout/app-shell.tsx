"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { useMarkPrivatePage, useSessionSync } from "@/features/auth/session-sync";
import { AppHeader } from "./app-header";
import { AppSidebar } from "./app-sidebar";

/** Lo único de la persona que llega al navegador para pintar el menú. */
export interface ShellUser {
  firstName: string;
  lastName: string;
  email: string;
}

/**
 * El marco de la aplicación. Lo pinta cada página, con la persona que esa página acaba de comprobar, y no el layout: así el
 * menú nunca es de una persona y los datos de otra.
 */
export function AppShell({
  user,
  permissions,
  children,
}: {
  user: ShellUser;
  /** Solo para el menú. */
  permissions: string[];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  useSessionSync();
  useMarkPrivatePage();
  return (
    <SidebarProvider>
      <a
        href="#contenido"
        className="bg-background sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("nav.skip")}
      </a>
      <AppSidebar user={user} permissions={permissions} />
      <SidebarInset>
        <AppHeader />
        <main id="contenido" className="flex-1 p-4 md:p-6">
          {children}
        </main>
      </SidebarInset>
      <Toaster />
    </SidebarProvider>
  );
}
