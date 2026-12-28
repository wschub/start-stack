import { LayoutDashboard, type LucideIcon, Settings, ShieldCheck, Users } from "lucide-react";

interface NavItem {
  to: `/${string}`;
  labelKey: "nav.dashboard" | "nav.users" | "nav.roles" | "nav.settings";
  icon: LucideIcon;
  /** Sin él no se ve la entrada. La página lo vuelve a comprobar, y la API decide. */
  permission?: string;
}

/** El menú lateral. Cada página nueva añade aquí su entrada. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard },
  { to: "/users", labelKey: "nav.users", icon: Users, permission: "users:read" },
  { to: "/roles", labelKey: "nav.roles", icon: ShieldCheck, permission: "roles:read" },
  { to: "/settings", labelKey: "nav.settings", icon: Settings, permission: "settings:read" },
];
