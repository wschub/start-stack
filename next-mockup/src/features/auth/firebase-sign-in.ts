import { deleteApp, initializeApp } from "firebase/app";
import {
  type Auth,
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { toAuthError } from "./firebase-errors";

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** Solo en desarrollo. */
  emulator?: string;
}

export interface Credentials {
  email: string;
  password: string;
}

/**
 * Usa Firebase para un solo paso. El SDK guarda la sesión solo en memoria y se descarta al terminar, también si algo falla: en
 * el navegador no queda ninguna credencial al alcance de JavaScript.
 */
export async function withFirebase<T>(
  { emulator, ...config }: FirebaseWebConfig,
  action: (auth: Auth) => Promise<T>,
): Promise<T> {
  // Nombre fijo: el SDK guarda estadísticas de uso por nombre, y uno distinto cada vez las acumularía.
  const app = initializeApp(config, "sign-in");
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    if (emulator) connectAuthEmulator(auth, emulator, { disableWarnings: true });
    try {
      return await action(auth);
    } finally {
      await auth.signOut().catch(() => undefined);
    }
  } catch (error) {
    throw toAuthError(error);
  } finally {
    await deleteApp(app).catch(() => undefined);
  }
}

/** Entra en Firebase y entrega el ID token a `consume`. */
export const withFirebaseSignIn = (
  config: FirebaseWebConfig,
  { email, password }: Credentials,
  consume: (idToken: string) => Promise<void>,
): Promise<void> =>
  withFirebase(config, async (auth) => {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await consume(await user.getIdToken());
  });
