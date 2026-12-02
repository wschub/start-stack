import type { ComponentType } from "react";
import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import { AppLayout } from "@/components/layout/app-layout";
import {
  RequireAuth,
  RequireAuthConfig,
  RequirePermission,
} from "@/features/auth/components/guards";
import { RouteLoading } from "./route-loading";

/**
 * Carga por ruta: cada pantalla es su propio trozo del bundle y solo se descarga al visitarla.
 * `load` es el `import()` del módulo y `name`, el componente que exporta.
 */
function page<M extends Record<string, ComponentType>>(
  load: () => Promise<M>,
  name: keyof M & string,
) {
  return async () => ({ Component: (await load())[name] });
}

/**
 * Las rutas de la aplicación (modo biblioteca de react-router, sin plugin de Vite ni SSR).
 * Un permiso se pide en dos sitios que deben coincidir: aquí (guard) y en NAV_ITEMS (menú).
 */
export const routes: RouteObject[] = [
  {
    HydrateFallback: RouteLoading,
    children: [
      { path: "login", lazy: page(() => import("@/features/auth/pages/login-page"), "LoginPage") },
      {
        element: <RequireAuthConfig flag="publicRegistration" />,
        children: [
          {
            path: "register",
            lazy: page(() => import("@/features/auth/pages/register-page"), "RegisterPage"),
          },
        ],
      },
      {
        element: <RequireAuthConfig flag="passwordReset" />,
        children: [
          {
            path: "forgot-password",
            lazy: page(
              () => import("@/features/auth/pages/forgot-password-page"),
              "ForgotPasswordPage",
            ),
          },
          {
            path: "reset-password",
            lazy: page(
              () => import("@/features/auth/pages/reset-password-page"),
              "ResetPasswordPage",
            ),
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          // Cambio obligatorio: pantalla propia, sin menú lateral.
          {
            path: "change-password",
            lazy: page(
              () => import("@/features/auth/pages/change-password-page"),
              "ChangePasswordPage",
            ),
          },
          {
            element: <AppLayout />,
            children: [
              {
                index: true,
                lazy: page(
                  () => import("@/features/dashboard/pages/dashboard-page"),
                  "DashboardPage",
                ),
              },
              {
                path: "profile",
                lazy: page(() => import("@/features/profile/pages/profile-page"), "ProfilePage"),
              },
              {
                element: <RequirePermission permission="users:read" />,
                children: [
                  {
                    path: "users",
                    lazy: page(() => import("@/features/users/pages/users-page"), "UsersPage"),
                  },
                ],
              },
              {
                element: <RequirePermission permission="roles:read" />,
                children: [
                  {
                    path: "roles",
                    lazy: page(() => import("@/features/roles/pages/roles-page"), "RolesPage"),
                  },
                ],
              },
              {
                element: <RequirePermission permission="settings:read" />,
                children: [
                  {
                    path: "settings",
                    lazy: page(
                      () => import("@/features/settings/pages/settings-page"),
                      "SettingsPage",
                    ),
                  },
                ],
              },
              { path: "403", lazy: page(() => import("@/pages/forbidden-page"), "ForbiddenPage") },
              { path: "*", lazy: page(() => import("@/pages/not-found-page"), "NotFoundPage") },
            ],
          },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (initialEntries: string[]) =>
  createMemoryRouter(routes, { initialEntries });
