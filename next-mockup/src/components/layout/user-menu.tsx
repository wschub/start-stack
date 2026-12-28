"use client";

import { ChevronsUpDown, LogOut, MonitorX, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { closeSession } from "@/features/auth/session-api";
import type { ShellUser } from "./app-shell";

/** La persona con sesión, con su perfil y «cerrar sesión». */
export function UserMenu({ user }: { user: ShellUser }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const initials = `${user.firstName[0] ?? ""}${user.lastName[0] ?? ""}`.toUpperCase();

  // JavaScript no puede borrar la cookie: si el servidor no contesta, la sesión sigue abierta y hay que decirlo.
  const signOut = (everywhere: boolean) => {
    setFailed(false);
    closeSession(everywhere).catch(() => setFailed(true));
  };

  return (
    <SidebarMenu>
      {failed ? (
        <li role="alert" className="text-destructive px-2 text-sm">
          {t("session.logoutFailed")}
        </li>
      ) : null}
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" aria-label={t("auth.userMenu")}>
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">
                  {user.firstName} {user.lastName}
                </span>
                <span className="text-muted-foreground truncate text-xs">{user.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile" prefetch={false}>
                <UserIcon /> {t("nav.profile")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => signOut(false)}>
              <LogOut /> {t("auth.logout")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => signOut(true)}>
              <MonitorX /> {t("session.logoutAll")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
