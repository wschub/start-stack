/** Textos que solo tiene esta web. El resto (`locales/`) es igual que en el frontend de React. */
export const extraEn = {
  session: {
    expired: "Your session has ended. Sign in again to continue.",
    unavailableTitle: "We could not load this page",
    unavailable: "The server is not responding. Your session is still open: try again.",
    retry: "Try again",
    logoutFailed: "We could not sign you out. Check your connection and try again.",
    logoutAll: "Sign out on all devices",
  },
  verify: {
    password: "Type your password again: we did not keep it while you verified your email.",
  },
};

export const extraEs: typeof extraEn = {
  session: {
    expired: "Tu sesión ha terminado. Inicia sesión de nuevo para continuar.",
    unavailableTitle: "No pudimos cargar esta página",
    unavailable: "El servidor no responde. Tu sesión sigue abierta: inténtalo de nuevo.",
    retry: "Reintentar",
    logoutFailed: "No se pudo cerrar la sesión. Revisa tu conexión e inténtalo de nuevo.",
    logoutAll: "Cerrar sesión en todos los dispositivos",
  },
  verify: {
    password: "Escribe otra vez tu contraseña: no la guardamos mientras verificas el correo.",
  },
};
