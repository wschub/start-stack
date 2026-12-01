import type { en } from "./en";

type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };

export const es: Shape<typeof en> = {
  common: { loading: "Cargando…", comingSoon: "Próximamente" },
  nav: {
    main: "Principal",
    dashboard: "Panel",
    users: "Usuarios",
    roles: "Roles",
    skip: "Saltar al contenido",
  },
  theme: { toggle: "Cambiar tema", light: "Claro", dark: "Oscuro", system: "Sistema" },
  language: { label: "Idioma", es: "Español", en: "English" },
  pages: {
    dashboard: { title: "Panel", description: "Un resumen de tu proyecto." },
    users: { title: "Usuarios", description: "Gestiona las personas que pueden entrar." },
    roles: { title: "Roles", description: "Gestiona los roles y sus permisos." },
    notFound: {
      title: "Página no encontrada",
      description: "La página que buscas no existe.",
      back: "Volver al panel",
    },
    forbidden: {
      title: "Acceso denegado",
      description: "No tienes permiso para ver esta página.",
      back: "Volver al panel",
    },
  },
};
