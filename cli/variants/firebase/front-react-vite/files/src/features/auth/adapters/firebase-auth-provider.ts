import { ApiError } from "@/lib/api/errors";
import type { AuthProvider, AuthProviderOptions, Credentials } from "../auth-provider";
import { isSessionOver, toAuthError } from "./firebase-errors";
import type { FirebaseSdk } from "./firebase-sdk";

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/**
 * Adaptador de Firebase Authentication:
 *
 * - La sesión es del SDK, que la guarda en el navegador y renueva el ID token. La API solo recibe ese token como
 *   `Bearer`; no hay cookie ni rutas de sesión.
 * - Ante un 401 el cliente pide `refresh()`, que fuerza un token nuevo (*single-flight*) y repite una sola vez.
 * - Toda sesión que termina hace también `signOut`, para que no reviva al recargar.
 * - El registro son dos pasos: la cuenta en Firebase y el usuario en la API. Si el segundo falla, la cuenta no se
 *   borra: repetir el registro con la misma contraseña lo retoma.
 */
export function createFirebaseAuthProvider(
  sdk: FirebaseSdk,
  { api }: Pick<AuthProviderOptions, "api">,
): AuthProvider {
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

  const emailTaken = () => new ApiError(409, "EMAIL_ALREADY_EXISTS", "The email is already in use");

  /** Crea la cuenta de Firebase o, si ya existe y la contraseña es la suya, entra para retomar el registro. */
  async function openAccount({ email, password }: Credentials): Promise<void> {
    try {
      return await sdk.createAccount(email, password);
    } catch (cause) {
      const error = toAuthError(cause);
      if (codeOf(error) !== "EMAIL_ALREADY_EXISTS") throw error;
    }
    try {
      await sdk.signIn(email, password);
    } catch (cause) {
      const error = toAuthError(cause);
      // No es su contraseña, o la cuenta está inhabilitada: para quien se registra, ese correo está ocupado.
      const taken = ["INVALID_CREDENTIALS", "ACCOUNT_INACTIVE"].includes(codeOf(error) ?? "");
      throw taken ? emailTaken() : error;
    }
  }

  // Elegir la contraseña nueva es cosa de la página de Firebase; cambiarla lo oculta `/auth/config`.
  const unavailable = () =>
    Promise.reject(new ApiError(501, "NOT_AVAILABLE", "Not available with Firebase"));

  return {
    capabilities: { resetByCode: false, resetsPasswordItself: true, adminSetsPassword: false },
    usesCookies: false,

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

    async register({ email, password, ...profile }) {
      await openAccount({ email, password });
      try {
        // El correo y el `uid` los saca la API del token.
        await api().request("/auth/register", { method: "POST", body: profile });
      } catch (error) {
        // Sin verificar, la sesión de Firebase hace falta para pedir el correo.
        if (codeOf(error) === "EMAIL_NOT_VERIFIED") throw error;
        await signOut();
        throw codeOf(error) === "IDENTITY_ALREADY_REGISTERED" ? emailTaken() : error;
      }
      await signOut();
    },

    async requestEmailVerification() {
      try {
        await sdk.sendVerificationEmail();
      } catch (error) {
        throw toAuthError(error);
      }
    },

    async requestPasswordReset({ email }) {
      try {
        await sdk.sendPasswordResetEmail(email);
      } catch (cause) {
        const error = toAuthError(cause);
        // Sin la protección contra enumeración, Firebase delata que no hay cuenta: aquí se responde igual.
        if (codeOf(error) !== "INVALID_CREDENTIALS") throw error;
      }
    },

    resetPassword: unavailable,
    changePassword: unavailable,
  };
}
