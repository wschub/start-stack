export const en = {
  common: { loading: "Loading…", comingSoon: "Coming soon" },
  nav: {
    main: "Main",
    dashboard: "Dashboard",
    users: "Users",
    roles: "Roles",
    skip: "Skip to content",
  },
  theme: { toggle: "Change theme", light: "Light", dark: "Dark", system: "System" },
  language: { label: "Language", es: "Español", en: "English" },
  pages: {
    dashboard: { title: "Dashboard", description: "An overview of your project." },
    users: { title: "Users", description: "Manage the people who can sign in." },
    roles: { title: "Roles", description: "Manage roles and their permissions." },
    notFound: {
      title: "Page not found",
      description: "The page you are looking for does not exist.",
      back: "Back to the dashboard",
    },
    forbidden: {
      title: "Access denied",
      description: "You do not have permission to see this page.",
      back: "Back to the dashboard",
    },
  },
} as const;
