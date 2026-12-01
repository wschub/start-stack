import { LayoutDashboard, ShieldCheck, Users, type LucideIcon } from "lucide-react";

export interface NavItem {
  /** Ruta absoluta. */
  to: string;
  /** Clave de traducción del texto del menú. */
  labelKey: "nav.dashboard" | "nav.users" | "nav.roles";
  icon: LucideIcon;
  /** `true` para que «/» solo marque activo en la ruta exacta. */
  end?: boolean;
}

/** El menú lateral. Cada feature añade aquí su entrada (y su ruta en router.tsx). */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, end: true },
  { to: "/users", labelKey: "nav.users", icon: Users },
  { to: "/roles", labelKey: "nav.roles", icon: ShieldCheck },
];
