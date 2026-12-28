import { getApps, initializeApp, type FirebaseOptions } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { i18n } from "@/i18n";

export interface FirebaseUser {
  uid: string;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

/** Lo único que el adaptador usa del SDK de Firebase; las pruebas ponen aquí uno simulado. */
export interface FirebaseSdk {
  /** Quién tiene sesión, una vez que el SDK leyó lo que guardó en el navegador. */
  currentUser(): Promise<FirebaseUser | null>;
  signIn(email: string, password: string): Promise<void>;
  /** Crea la cuenta y deja su sesión abierta. */
  createAccount(email: string, password: string): Promise<void>;
  /** Envía el correo de verificación a quien tiene sesión. */
  sendVerificationEmail(): Promise<void>;
  sendPasswordResetEmail(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Avisa con el `uid` cada vez que cambia quién tiene sesión, también desde otra pestaña. */
  onUserChanged(listener: (uid: string | null) => void): void;
}

export function createFirebaseSdk(config: FirebaseOptions): FirebaseSdk {
  // Una sola app de Firebase: el modo estricto de React crea los servicios dos veces.
  // `getAuth` usa la persistencia por defecto del navegador (IndexedDB): sobrevive a recargas y la comparten
  // las pestañas (ver «Sesión» en el README).
  const auth = getAuth(getApps()[0] ?? initializeApp(config));
  // Los correos y la página de Firebase salen en el idioma de la interfaz.
  const applyLanguage = () => {
    auth.languageCode = i18n.resolvedLanguage ?? null;
  };
  return {
    async currentUser() {
      await auth.authStateReady();
      return auth.currentUser;
    },
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    async createAccount(email, password) {
      await createUserWithEmailAndPassword(auth, email, password);
    },
    async sendVerificationEmail() {
      if (!auth.currentUser) throw new Error("No Firebase session to verify");
      applyLanguage();
      await sendEmailVerification(auth.currentUser);
    },
    async sendPasswordResetEmail(email) {
      applyLanguage();
      await sendPasswordResetEmail(auth, email);
    },
    signOut: () => signOut(auth),
    onUserChanged(listener) {
      onAuthStateChanged(auth, (user) => listener(user?.uid ?? null));
    },
  };
}
