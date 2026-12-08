import { createJwtAuthProvider } from "./adapters/jwt-auth-provider";
import type { AuthProviderFactory } from "./auth-provider";

/** El proveedor de identidad de la aplicación. Es el único sitio que elige uno. */
export const createAuthProvider: AuthProviderFactory = createJwtAuthProvider;

/** Variables sin las que el proveedor no puede arrancar; la aplicación las enseña en vez de fallar. */
export const missingSettings = (): string[] => [];
