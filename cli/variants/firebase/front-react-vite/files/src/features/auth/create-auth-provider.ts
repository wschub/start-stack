import { createFirebaseAuthProvider } from "./adapters/firebase-auth-provider";
import { createFirebaseSdk } from "./adapters/firebase-sdk";
import type { AuthProviderFactory } from "./auth-provider";

const REQUIRED = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
] as const;

type Settings = Partial<Record<(typeof REQUIRED)[number], string>>;

/** Variables sin las que el proveedor no puede arrancar; la aplicación las enseña en vez de fallar. */
export const missingSettings = (env: Settings = import.meta.env): string[] =>
  REQUIRED.filter((name) => !env[name]?.trim());

/** El proveedor de identidad de la aplicación. Es el único sitio que elige uno. */
export const createAuthProvider: AuthProviderFactory = (options) =>
  createFirebaseAuthProvider(
    createFirebaseSdk({
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    }),
    options,
  );
