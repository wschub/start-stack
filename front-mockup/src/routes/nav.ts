import { LayoutDashboard, Settings, ShieldCheck, Users, type LucideIcon } from "lucide-react";

export interface NavItem {
  /** Ruta absoluta. */
  to: string;
  /** Clave de traducción del texto del menú. */
  labelKey: "nav.dashboard" | "nav.users" | "nav.roles" | "nav.settings";
  icon: LucideIcon;
  /** `true` para que «/» solo marque activo en la ruta exacta. */
  end?: boolean;
  /** Permiso necesario para ver la entrada (se oculta con `can()`); sin él, la ve cualquiera con sesión. */
  permission?: string;
}

/** El menú lateral. Cada feature añade aquí su entrada (y su ruta, con el mismo permiso, en router.tsx). */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, end: true },
  { to: "/users", labelKey: "nav.users", icon: Users, permission: "users:read" },
  { to: "/roles", labelKey: "nav.roles", icon: ShieldCheck, permission: "roles:read" },
  { to: "/settings", labelKey: "nav.settings", icon: Settings, permission: "settings:read" },
];
