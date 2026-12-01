import type { Architecture } from "../registry.ts";

/** Algo que debe seguir en un proyecto `firebase` para que funcione; lo revisa `doctor`. */
export interface AuthCheck {
  path: string;
  includes: string;
  message: string;
}

/** Piezas que son iguales en todas las arquitecturas. */
const COMMON: AuthCheck[] = [
  {
    path: "package.json",
    includes: '"firebase-admin"',
    message: "the dependency firebase-admin is missing",
  },
  {
    path: ".env.example",
    includes: "FIREBASE_PROJECT_ID",
    message: "the FIREBASE_* variables are not documented",
  },
  {
    path: "src/config/env.ts",
    includes: "FIREBASE_PRIVATE_KEY",
    message: "the FIREBASE_* variables are not validated",
  },
];

/** Dónde vive el adaptador de Firebase en cada arquitectura, y qué archivo lo conecta. */
const ADAPTER: Partial<Record<Architecture, string>> = {
  hexagonal: "src/modules/auth/infrastructure/identity/firebase-identity-provider.ts",
  mvc: "src/lib/identity/firebase-identity-provider.ts",
  clean: "src/frameworks/identity/firebase-identity-provider.ts",
  ddd: "src/contexts/identity/infrastructure/identity/firebase-identity-provider.ts",
};

export function firebaseChecks(architecture: Architecture): AuthCheck[] {
  const adapter = ADAPTER[architecture];
  return [
    ...COMMON,
    ...(adapter
      ? [
          { path: adapter, includes: "FirebaseIdentityProvider", message: "the Firebase adapter is missing" },
        ]
      : []),
    {
      path: "src/composition.ts",
      includes: "FirebaseIdentityProvider",
      message: "the composition does not wire the Firebase adapter",
    },
  ];
}
