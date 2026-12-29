import { parseEnv } from "node:util";
import type { Frontend, FrontendInfo } from "../frontend.ts";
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

/** Las tres de la cuenta de servicio: sin ellas la API generada no arranca. */
export const FIREBASE_CREDENTIALS = [
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY",
] as const;

export const ENVIRONMENT_CREDENTIALS = "FIREBASE_USE_DEFAULT_CREDENTIALS=true";

const HOW_TO_GET =
  "Firebase console: Project settings → Service accounts → Generate new private key " +
  `(or set ${ENVIRONMENT_CREDENTIALS} to use gcloud or Cloud Run credentials)`;

/**
 * Qué decir de las credenciales en el `.env` del proyecto (`undefined` si no hay nada que avisar). Solo
 * mira qué variables están vacías: los valores no salen nunca en el mensaje.
 */
export function credentialsWarning(content: string | undefined, path: string): string | undefined {
  if (content === undefined) {
    return (
      `there is no ${path}: copy .env.example and fill in ${FIREBASE_CREDENTIALS.join(", ")}. ` +
      `${HOW_TO_GET}.`
    );
  }
  const env = parseEnv(content);
  if (env["FIREBASE_USE_DEFAULT_CREDENTIALS"] === "true") return undefined;
  const missing = FIREBASE_CREDENTIALS.filter((name) => !env[name]);
  if (missing.length === 0) return undefined;
  return `empty in ${path}: ${missing.join(", ")}. The API will not start without them. ${HOW_TO_GET}.`;
}

const FIREBASE_SDK: AuthCheck = {
  path: "package.json",
  includes: '"firebase"',
  message: "the dependency firebase is missing in the frontend",
};

/** Lo que debe seguir en el frontend de un proyecto `firebase` (rutas dentro de su carpeta). */
export const FRONTEND_CHECKS: Record<Exclude<Frontend, "none">, AuthCheck[]> = {
  "react-vite": [
    FIREBASE_SDK,
  {
    path: "src/features/auth/create-auth-provider.ts",
    includes: "createFirebaseAuthProvider",
    message: "the frontend does not use the Firebase adapter",
  },
  ],
  next: [
    FIREBASE_SDK,
    {
      path: "src/server/api-routes.ts",
      includes: "/auth/session",
      message: "the frontend does not open the session at the API",
    },
  ],
};

const WEB_HOW_TO_GET = "Firebase console: Project settings → Your apps → Web app";

export interface EnvFile {
  content: string | undefined;
  /** Cómo se nombra en los mensajes. */
  path: string;
}

/**
 * Qué decir de las variables de Firebase del frontend: las que faltan, o que su proyecto no es el de la API (que
 * entonces rechazaría todos los tokens). Los valores no salen nunca en el mensaje.
 */
export function webSettingsWarning(
  web: EnvFile & { local: string | undefined },
  api: EnvFile,
  settings: FrontendInfo["firebaseSettings"],
): string | undefined {
  const projectVariable = settings[2];
  if (web.content === undefined && web.local === undefined) {
    return `there is no ${web.path}: copy .env.example and fill in ${settings.join(", ")}. ${WEB_HOW_TO_GET}.`;
  }
  // En Vite y en Next.js, .env.local manda sobre .env.
  const env = { ...parseEnv(web.content ?? ""), ...parseEnv(web.local ?? "") };
  const missing = settings.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    return `empty in ${web.path}: ${missing.join(", ")}. The web application will not let anyone sign in without them. ${WEB_HOW_TO_GET}.`;
  }
  const project = parseEnv(api.content ?? "")["FIREBASE_PROJECT_ID"]?.trim();
  if (!project || project === env[projectVariable]?.trim()) return undefined;
  return (
    `${projectVariable} in ${web.path} is not the same project as FIREBASE_PROJECT_ID in ${api.path}: ` +
    "the API will reject every sign-in."
  );
}
