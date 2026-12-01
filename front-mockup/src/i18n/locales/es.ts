import type { en } from "./en";

type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };

export const es: Shape<typeof en> = {
  common: { loading: "Cargando…", comingSoon: "Próximamente" },
  nav: {
    main: "Principal",
    dashboard: "Panel",
    users: "Usuarios",
    roles: "Roles",
    profile: "Perfil",
    skip: "Saltar al contenido",
  },
  theme: { toggle: "Cambiar tema", light: "Claro", dark: "Oscuro", system: "Sistema" },
  language: { label: "Idioma", es: "Español", en: "English" },
  auth: {
    login: {
      title: "Inicia sesión en tu cuenta",
      description: "Escribe tu correo y tu contraseña para continuar.",
      email: "Correo electrónico",
      password: "Contraseña",
      submit: "Entrar",
    },
    validation: {
      required: "Este campo es obligatorio.",
      invalidEmail: "Escribe un correo válido.",
    },
    errors: {
      invalidCredentials: "Correo o contraseña incorrectos.",
      accountInactive: "Esta cuenta está inactiva. Contacta con un administrador.",
      tooManyAttempts: "Demasiados intentos. Prueba de nuevo en unos minutos.",
      network: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.",
      unknown: "Algo salió mal. Inténtalo de nuevo.",
    },
    logout: "Cerrar sesión",
    userMenu: "Menú de usuario",
  },
  dashboard: {
    error: "No se pudo cargar",
    kpi: {
      users: "Usuarios totales",
      active: "Usuarios activos",
      inactive: "Usuarios inactivos",
      roles: "Roles",
    },
  },
  profile: {
    name: "Nombre",
    email: "Correo",
    status: "Estado",
    locale: "Idioma",
    country: "País",
    phone: "Teléfono",
    createdAt: "Miembro desde",
    roles: "Roles",
    permissions: "Permisos",
  },
  pages: {
    profile: { title: "Perfil", description: "Los datos de tu cuenta." },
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
