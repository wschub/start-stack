import type { TokenSource } from "@/lib/api/client";
import type { LoginResponse } from "@/lib/api/types";

export interface Credentials {
  email: string;
  password: string;
}

/**
 * Cómo se autentica la aplicación. La interfaz es lo único que conoce el resto del código: hoy la
 * implementa el adaptador JWT (`adapters/jwt-auth-provider.ts`); otro backend (p. ej. Firebase)
 * aportaría su propio adaptador sin tocar pantallas ni guards.
 */
export interface AuthProvider extends TokenSource {
  /** Abre la sesión. Deja el access token en memoria. */
  login(credentials: Credentials): Promise<LoginResponse>;
  /** Cierra la sesión (en el servidor y en memoria). Nunca falla: la sesión local se descarta siempre. */
  logout(): Promise<void>;
  /**
   * Sustituye el access token en memoria. Lo usa el cambio de contraseña: el servidor cierra las demás
   * sesiones y devuelve una nueva para este dispositivo (la cookie de refresh la gestiona el navegador).
   */
  adoptAccessToken(accessToken: string): void;
}
