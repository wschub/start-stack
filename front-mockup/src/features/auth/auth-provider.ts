import type { ApiClient, TokenSource } from "@/lib/api/client";

export interface Credentials {
  email: string;
  password: string;
}

export interface NewAccount extends Credentials {
  firstName: string;
  lastName: string;
  locale?: string;
}

export type ResetMethod = "link" | "code";

export type PasswordReset =
  { token: string; password: string } | { email: string; code: string; password: string };

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

/** Lo que cambia en las pantallas según el proveedor. Miran esto, nunca cuál es. */
export interface AuthCapabilities {
  /** Se puede recuperar la contraseña con un código, además de con un enlace. */
  resetByCode: boolean;
  /** La recuperación no pasa por la API: está disponible aunque `/auth/config` diga que no. */
  resetsPasswordItself: boolean;
  /** Quien da de alta a otra persona le pone la contraseña inicial. Si no, cada una elige la suya. */
  adminSetsPassword: boolean;
}

/**
 * Cómo se autentica la aplicación. La interfaz es lo único que conoce el resto del código: hoy la
 * implementa el adaptador JWT (`adapters/jwt-auth-provider.ts`); otro proveedor (p. ej. Firebase)
 * aportaría su propio adaptador, elegido en `create-auth-provider.ts`, sin tocar pantallas ni guards.
 */
export interface AuthProvider extends TokenSource {
  readonly capabilities: AuthCapabilities;
  /** La sesión con la API viaja en cookies: las peticiones deben llevarlas. */
  readonly usesCookies: boolean;
  /** Abre la sesión. */
  login(credentials: Credentials): Promise<unknown>;
  /** Cierra la sesión (en el servidor y en este navegador). Nunca falla: la sesión local se descarta siempre. */
  logout(): Promise<void>;
  /**
   * Crea la cuenta sin abrir sesión. Con `EMAIL_NOT_VERIFIED` queda a medias: se repite, con los mismos datos,
   * cuando la persona haya verificado su correo.
   */
  register(account: NewAccount): Promise<void>;
  /** Envía el correo de verificación de un registro a medias. */
  requestEmailVerification(): Promise<void>;
  /** Pide las instrucciones para recuperar la contraseña; responde igual exista o no la cuenta. */
  requestPasswordReset(request: { email: string; method: ResetMethod }): Promise<void>;
  /** Canjea el token o el código por una contraseña nueva. */
  resetPassword(reset: PasswordReset): Promise<void>;
  /** Cambia la contraseña de la sesión abierta, que sigue abierta. */
  changePassword(change: PasswordChange): Promise<void>;
  /**
   * La aplicación da la sesión por terminada sin que nadie la cierre (caducó o la cuenta se desactivó): el
   * proveedor descarta lo que guarde en este navegador.
   */
  endSession(): void;
  /** Avisa cuando la sesión se cierra fuera de esta pestaña. */
  onSessionEnded(listener: () => void): void;
}

export interface AuthProviderOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  /** El cliente de la API; se pide al usarlo porque él, a su vez, necesita al proveedor para el token. */
  api: () => ApiClient;
}

export type AuthProviderFactory = (options: AuthProviderOptions) => AuthProvider;
