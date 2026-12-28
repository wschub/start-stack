import { createPrivateKey } from "node:crypto";
import { z } from "zod";

const postgresUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  return ["postgres:", "postgresql:"].includes(new URL(value).protocol);
}, "must be a PostgreSQL connection URL");

/** Un origen es esquema + host (+ puerto), sin barra final ni ruta. */
function isOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && url.origin === value;
}

/** Booleano con valor por defecto. Lo usan los patrones que añaden variables (p. ej. outbox: OUTBOX_WORKER). */
export function booleanFlag(fallback: "true" | "false") {
  return z.preprocess(
    (value) => value ?? fallback,
    z.enum(["true", "false"]).transform((value) => value === "true"),
  );
}

/** Booleano opcional: sin definir queda `undefined` (no hay valor inicial), con un valor que no sea true/false falla. */
function optionalBooleanFlag() {
  return z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true"));
}

const originList = z.preprocess(
  (value) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : (value ?? []),
  z.array(z.string().refine(isOrigin, "must be an origin such as https://app.example.com")),
);

/** Texto opcional: una variable vacía (como la deja .env.example) cuenta como ausente. */
const optionalText = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional(),
);

const SERVICE_ACCOUNT = [
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY",
] as const;

const HOW_TO_GET_CREDENTIALS =
  "required. Get them in the Firebase console: Project settings → Service accounts → Generate new private key, " +
  "and copy project_id, client_email and private_key from the downloaded JSON into .env. " +
  "To use Google's environment credentials instead (gcloud, Cloud Run), set FIREBASE_USE_DEFAULT_CREDENTIALS=true";

const KEY_FORMAT =
  "the private key cannot be read. Copy the whole private_key value of the service account JSON, from " +
  "-----BEGIN PRIVATE KEY----- to -----END PRIVATE KEY-----, with the line breaks written as \\n, " +
  "without extra literal quotes and without truncating it";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: postgresUrl,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // Valor INICIAL del ajuste `public_registration`; una vez que alguien lo cambia en la aplicación, manda la BD.
  PUBLIC_REGISTRATION: optionalBooleanFlag(),
  // Cuánto dura en memoria la copia de los ajustes (otras instancias ven un cambio en como máximo este tiempo).
  SETTINGS_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(300).default(5),
  CORS_ORIGINS: originList,
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  // 32 bytes son 43 caracteres en base64url. Vacío (así llega de docker compose) es no tenerlo.
  PROXY_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(43, "must be at least 32 random bytes").optional(),
  ),
  // Firebase: las tres de la cuenta de servicio son obligatorias, salvo que se pidan las credenciales del
  // entorno (gcloud en local, Cloud Run) con FIREBASE_USE_DEFAULT_CREDENTIALS.
  FIREBASE_USE_DEFAULT_CREDENTIALS: booleanFlag("false"),
  FIREBASE_PROJECT_ID: optionalText,
  FIREBASE_CLIENT_EMAIL: optionalText,
  FIREBASE_PRIVATE_KEY: optionalText,
  FIREBASE_CHECK_REVOKED: booleanFlag("false"),
  FIREBASE_REQUIRE_EMAIL_VERIFIED: booleanFlag("false"),
  // Sesión en una cookie HttpOnly, además del Bearer. La usa un frontend con servidor propio (Next.js).
  SESSION_COOKIE_ENABLED: booleanFlag("false"),
  // Entre 5 minutos y 14 días, los límites de Firebase. No se renueva: al caducar hay que volver a entrar.
  SESSION_COOKIE_TTL_SECONDS: z.coerce.number().int().min(300).max(1_209_600).default(432_000),
  // start-stack:env-schema
});

/** Nombres de todas las variables que valida el esquema; .env.example debe documentar las mismas. */
export const ENV_VARIABLES: readonly string[] = Object.keys(schema.shape);

/** Las duraciones de los tokens están expresadas en segundos. */
export type Env = z.infer<typeof schema>;

export class EnvError extends Error {
  readonly variables: readonly string[];

  constructor(variables: readonly string[], reason?: string) {
    super(
      `Invalid or missing environment variables: ${variables.join(", ")}${reason ? ` (${reason})` : ""}`,
    );
    this.name = "EnvError";
    this.variables = variables;
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const variables = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new EnvError(variables);
  }

  const env = result.data;
  if (!env.FIREBASE_USE_DEFAULT_CREDENTIALS) checkServiceAccount(env);
  return env;
}

export interface ConfigWarning {
  variable: string;
  message: string;
}

/** Configuración que en producción casi seguro es un olvido. Se avisa al arrancar, sin impedirlo. */
export function productionWarnings(env: Env): ConfigWarning[] {
  if (env.NODE_ENV !== "production") return [];
  return [...corsWarnings(env), ...revocationWarnings(env)];
}

function corsWarnings(env: Env): ConfigWarning[] {
  if (env.CORS_ORIGINS.length === 0) {
    return [
      {
        variable: "CORS_ORIGINS",
        message: "is empty: a browser app on another origin cannot call the API",
      },
    ];
  }
  if (env.CORS_ORIGINS.some((origin) => origin.startsWith("http:"))) {
    return [
      { variable: "CORS_ORIGINS", message: "includes http:// origins: use https:// in production" },
    ];
  }
  return [];
}

/** Sin comprobar la revocación, un ID token ya emitido vale hasta que caduca (1 h). */
function revocationWarnings(env: Env): ConfigWarning[] {
  if (env.FIREBASE_CHECK_REVOKED) return [];
  return [
    {
      variable: "FIREBASE_CHECK_REVOKED",
      message:
        "is false: accounts disabled or sessions revoked in Firebase stay valid for up to 1 h; " +
        "deactivating users from the API is immediate",
    },
  ];
}

/** Sin cuenta de servicio utilizable no se arranca: Firebase solo fallaría en la primera petición, con un 500. */
function checkServiceAccount(env: Env): void {
  const missing = SERVICE_ACCOUNT.filter((name) => env[name] === undefined);
  if (missing.length > 0) throw new EnvError(missing, HOW_TO_GET_CREDENTIALS);
  if (!isReadableKey(env.FIREBASE_PRIVATE_KEY ?? "")) {
    throw new EnvError(["FIREBASE_PRIVATE_KEY"], KEY_FORMAT);
  }
}

function isReadableKey(key: string): boolean {
  try {
    // Los "\n" escritos como texto se convierten igual que al entregar la clave a Firebase.
    createPrivateKey(key.replaceAll("\\n", "\n"));
    return true;
  } catch {
    // El motivo no se propaga: podría citar trozos de la clave.
    return false;
  }
}
