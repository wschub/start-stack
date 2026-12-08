import { ApiError } from "@/lib/api/errors";
import type { AuthProvider } from "../auth-provider";
import { isSessionOver, toAuthError } from "./firebase-errors";
import type { FirebaseSdk } from "./firebase-sdk";

/**
 * Adaptador de Firebase Authentication:
 *
 * - La sesión es del SDK, que la guarda en el navegador y renueva el ID token. La API solo recibe ese token como
 *   `Bearer`; no hay cookie ni rutas de sesión.
 * - Ante un 401 el cliente pide `refresh()`, que fuerza un token nuevo (*single-flight*) y repite una sola vez.
 * - Toda sesión que termina hace también `signOut`, para que no reviva al recargar.
 */
export function createFirebaseAuthProvider(sdk: FirebaseSdk): AuthProvider {
  let inflight: Promise<string | null> | null = null;

  // Salir no puede fallar: si el SDK no logra borrar lo guardado, la aplicación sale igualmente.
  const signOut = () => sdk.signOut().catch(() => undefined);

  async function idToken(forceRefresh: boolean): Promise<string | null> {
    try {
      const user = await sdk.currentUser();
      return user ? await user.getIdToken(forceRefresh) : null;
    } catch (error) {
      if (!isSessionOver(error)) throw toAuthError(error);
      await signOut();
      return null;
    }
  }

  // Registro y recuperación llegan en la siguiente entrega; el cambio de contraseña lo oculta `/auth/config`.
  const unavailable = () =>
    Promise.reject(new ApiError(501, "NOT_AVAILABLE", "Not available with Firebase yet"));

  return {
    capabilities: { resetByCode: false, resetsPasswordItself: false },

    getAccessToken: () => idToken(false),

    refresh() {
      inflight ??= idToken(true).finally(() => {
        inflight = null;
      });
      return inflight;
    },

    async login({ email, password }) {
      try {
        await sdk.signIn(email, password);
      } catch (error) {
        throw toAuthError(error);
      }
    },

    logout: signOut,
    endSession: () => void signOut(),

    onSessionEnded(listener) {
      let current: string | null = null;
      sdk.onUserChanged((uid) => {
        // Solo importa dejar de ser quien se era: salir, o que entre otra cuenta.
        const left = current !== null && uid !== current;
        current = uid;
        if (left) listener();
      });
    },

    register: unavailable,
    requestPasswordReset: unavailable,
    resetPassword: unavailable,
    changePassword: unavailable,
  };
}
