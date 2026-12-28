import { deleteApp, initializeApp } from "firebase/app";
import { inMemoryPersistence, initializeAuth, signInWithEmailAndPassword } from "firebase/auth";
import { toAuthError } from "./firebase-errors";

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
}

export interface Credentials {
  email: string;
  password: string;
}

/**
 * Entra en Firebase y entrega el ID token a `consume`. El SDK guarda la sesión solo en memoria y se descarta al terminar, también
 * si algo falla: en el navegador no queda ninguna credencial al alcance de JavaScript.
 */
export async function withFirebaseSignIn(
  config: FirebaseWebConfig,
  { email, password }: Credentials,
  consume: (idToken: string) => Promise<void>,
): Promise<void> {
  // Nombre fijo: el SDK guarda estadísticas de uso por nombre, y uno distinto cada vez las acumularía.
  const app = initializeApp(config, "sign-in");
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await consume(await user.getIdToken());
    await auth.signOut();
  } catch (error) {
    throw toAuthError(error);
  } finally {
    await deleteApp(app).catch(() => undefined);
  }
}
