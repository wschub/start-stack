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

const REQUIRED_IN_PRODUCTION = [
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY",
] as const;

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
  // Firebase: opcionales en desarrollo (valen las credenciales por defecto de Google); en producción
  // son obligatorias y la API no arranca sin ellas.
  FIREBASE_PROJECT_ID: optionalText,
  FIREBASE_CLIENT_EMAIL: optionalText,
  FIREBASE_PRIVATE_KEY: optionalText,
  FIREBASE_CHECK_REVOKED: booleanFlag("false"),
  FIREBASE_REQUIRE_EMAIL_VERIFIED: booleanFlag("false"),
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
  if (env.NODE_ENV === "production") {
    const missing = REQUIRED_IN_PRODUCTION.filter((name) => env[name] === undefined);
    if (missing.length > 0) throw new EnvError(missing, "required in production");
  }
  return env;
}
