import "server-only";
import { z } from "zod";

const http = (value: string) =>
  URL.canParse(value) && ["http:", "https:"].includes(new URL(value).protocol);

const optional = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

const schema = z
  .object({
    API_URL: z
      .string("is required")
      .refine(
        (value) => http(value) && !/[?#@]/.test(value),
        "must be an http(s) URL, with no user, query or fragment",
      )
      .transform((value) => value.replace(/\/+$/, "")),
    APP_ORIGIN: z
      .string("is required")
      .refine(
        (value) => http(value) && new URL(value).origin === value,
        "must be an origin such as https://app.example.com, with no path or trailing slash",
      ),
    CLIENT_IP_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    // 32 bytes son 43 caracteres en base64url.
    PROXY_SECRET: optional.refine(
      (value) => value === undefined || value.length >= 43,
      "must be at least 32 random bytes",
    ),
    FIREBASE_WEB_API_KEY: optional,
    FIREBASE_WEB_AUTH_DOMAIN: optional,
    FIREBASE_WEB_PROJECT_ID: optional,
    FIREBASE_AUTH_EMULATOR_HOST: optional.refine(
      (value) => value === undefined || /^[a-z0-9.-]+:\d{1,5}$/i.test(value),
      "must be host:port, such as 127.0.0.1:9099",
    ),
  })
  .refine((env) => env.CLIENT_IP_HOPS === 0 || env.PROXY_SECRET !== undefined, {
    path: ["PROXY_SECRET"],
    message: "is required when CLIENT_IP_HOPS is not 0",
  });

export type Env = z.infer<typeof schema>;

/** Valida la configuración. El error nombra las variables, nunca sus valores. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`);
  throw new Error(`Invalid configuration: ${problems.join("; ")}. See .env.example.`);
}

let current: Env | undefined;

/** La configuración de este servidor. Se lee al arrancar, no al compilar: la misma compilación vale para otro entorno. */
export function env(): Env {
  return (current ??= parseEnv(process.env));
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** La dirección del emulador, solo en desarrollo. */
  emulator?: string;
}

export const isDevelopment = (): boolean => process.env.NODE_ENV === "development";

/** El emulador de Firebase, solo con `next dev`. En producción la variable no hace nada. */
export function authEmulator(source: Env = env()): string | undefined {
  const host = source.FIREBASE_AUTH_EMULATOR_HOST;
  return isDevelopment() && host ? `http://${host}` : undefined;
}

/** Los datos públicos de Firebase que necesita la página de entrada, o las variables que faltan. */
export function firebaseWebConfig(source: Env = env()): FirebaseWebConfig | { missing: string[] } {
  const { FIREBASE_WEB_API_KEY, FIREBASE_WEB_AUTH_DOMAIN, FIREBASE_WEB_PROJECT_ID } = source;
  if (FIREBASE_WEB_API_KEY && FIREBASE_WEB_AUTH_DOMAIN && FIREBASE_WEB_PROJECT_ID) {
    const emulator = authEmulator(source);
    return {
      apiKey: FIREBASE_WEB_API_KEY,
      authDomain: FIREBASE_WEB_AUTH_DOMAIN,
      projectId: FIREBASE_WEB_PROJECT_ID,
      ...(emulator ? { emulator } : {}),
    };
  }
  const values = { FIREBASE_WEB_API_KEY, FIREBASE_WEB_AUTH_DOMAIN, FIREBASE_WEB_PROJECT_ID };
  return { missing: Object.keys(values).filter((name) => !values[name as keyof typeof values]) };
}
