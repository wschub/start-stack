import { z } from "zod";
import { isValidDuration, parseDuration } from "../shared/duration.ts";

const postgresUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  return ["postgres:", "postgresql:"].includes(new URL(value).protocol);
}, "must be a PostgreSQL connection URL");

const MAX_ACCESS_TOKEN_SECONDS = 24 * 60 * 60;
const MAX_REFRESH_TOKEN_SECONDS = 90 * 24 * 60 * 60;
const MAX_PASSWORD_RESET_SECONDS = 24 * 60 * 60;

/** Duración con unidad (30s, 50m, 1h, 7d) que se entrega ya convertida a segundos. */
function duration(fallback: string, maxSeconds: number) {
  return z.preprocess(
    (value) => value ?? fallback,
    z
      .string()
      .refine(isValidDuration, "must look like 30s, 50m, 1h or 7d")
      .transform(parseDuration)
      .refine((seconds) => seconds <= maxSeconds, "is too long"),
  );
}

/** Un origen es esquema + host (+ puerto), sin barra final ni ruta. */
function isOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && url.origin === value;
}

/** URL http(s) completa de una página del front, por ejemplo la de cambio de contraseña. */
function isHttpUrl(value: string): boolean {
  return URL.canParse(value) && ["http:", "https:"].includes(new URL(value).protocol);
}

/** URL de esta máquina: lo único que se espera en un entorno local. */
function isLocalUrl(value: string): boolean {
  return ["localhost", "127.0.0.1"].includes(new URL(value).hostname);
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

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: postgresUrl,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "must be at least 32 characters")
    .refine((value) => !value.startsWith("change-me"), "must not be the example placeholder"),
  JWT_ISSUER: z.string().min(1).default("ddd-mockup"),
  JWT_AUDIENCE: z.string().min(1).default("ddd-mockup-api"),
  ACCESS_TOKEN_EXPIRATION_TIME: duration("60m", MAX_ACCESS_TOKEN_SECONDS),
  REFRESH_TOKEN_EXPIRATION_TIME: duration("7d", MAX_REFRESH_TOKEN_SECONDS),
  PASSWORD_RESET_EXPIRATION_TIME: duration("30m", MAX_PASSWORD_RESET_SECONDS),
  PASSWORD_RESET_URL: z
    .string()
    .refine(isHttpUrl, "must be an http(s) URL")
    .default("http://localhost:5173/reset-password"),
  // Solo para local: escribe en el log el enlace (o código) de recuperación. loadEnv impide encenderla en un servidor.
  PASSWORD_RESET_LOG_LINK: booleanFlag("false"),
  // Valor INICIAL del ajuste `public_registration`; una vez que alguien lo cambia en la aplicación, manda la BD.
  PUBLIC_REGISTRATION: optionalBooleanFlag(),
  // Cuánto dura en memoria la copia de los ajustes (otras instancias ven un cambio en como máximo este tiempo).
  SETTINGS_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(300).default(5),
  COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("strict"),
  CORS_ORIGINS: originList,
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  // 32 bytes son 43 caracteres en base64url. Vacío (así llega de docker compose) es no tenerlo.
  PROXY_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(43, "must be at least 32 random bytes").optional(),
  ),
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

// En un proyecto con frontend el .env está en backend/ y compose no lo lee solo: el `up -d` termina bien y la
// API sale. El mensaje es lo único que se ve en el log.
const PASS_THE_ENV_FILE =
  "with docker compose and the .env in backend/, run: " +
  "docker compose --env-file backend/.env --profile app up --build";

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const variables = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new EnvError(
      variables,
      variables.includes("JWT_ACCESS_SECRET") ? PASS_THE_ENV_FILE : undefined,
    );
  }

  const env = result.data;
  if (env.REFRESH_TOKEN_EXPIRATION_TIME <= env.ACCESS_TOKEN_EXPIRATION_TIME) {
    throw new EnvError(
      ["REFRESH_TOKEN_EXPIRATION_TIME"],
      "must be longer than ACCESS_TOKEN_EXPIRATION_TIME",
    );
  }
  if (env.COOKIE_SAME_SITE === "none" && env.NODE_ENV !== "production") {
    throw new EnvError(
      ["COOKIE_SAME_SITE"],
      "none requires NODE_ENV=production because the cookie must be Secure",
    );
  }
  if (env.PASSWORD_RESET_LOG_LINK) checkResetLogLink(env);
  return env;
}

const TURN_LOG_LINK_OFF =
  "To fix it, set PASSWORD_RESET_LOG_LINK=false (or remove it) in .env or in the server's variables";

/** El enlace de recuperación en el log permite apoderarse de la cuenta: solo se admite en local. */
function checkResetLogLink(env: Env): void {
  if (env.NODE_ENV === "production") {
    throw new EnvError(
      ["PASSWORD_RESET_LOG_LINK"],
      `cannot be true with NODE_ENV=production: the logs would contain password reset secrets. ${TURN_LOG_LINK_OFF}`,
    );
  }
  if (!isLocalUrl(env.PASSWORD_RESET_URL)) {
    throw new EnvError(
      ["PASSWORD_RESET_LOG_LINK"],
      "true is only allowed when PASSWORD_RESET_URL points to localhost or 127.0.0.1; " +
        `this looks like a local .env that ended up on a server. ${TURN_LOG_LINK_OFF}`,
    );
  }
}

export interface ConfigWarning {
  variable: string;
  message: string;
}

/** Configuración que en producción casi seguro es un olvido. Se avisa al arrancar, sin impedirlo. */
export function productionWarnings(env: Env): ConfigWarning[] {
  if (env.NODE_ENV !== "production") return [];
  const warnings: ConfigWarning[] = [];
  if (isLocalUrl(env.PASSWORD_RESET_URL) || env.PASSWORD_RESET_URL.startsWith("http:")) {
    warnings.push({
      variable: "PASSWORD_RESET_URL",
      message: "should be the public https:// page of your front end: reset links would not work",
    });
  }
  if (env.CORS_ORIGINS.length === 0) {
    warnings.push({
      variable: "CORS_ORIGINS",
      message:
        "is empty: a browser app cannot keep its session (refresh and logout answer 403, even on the same origin)",
    });
  } else if (env.CORS_ORIGINS.some((origin) => origin.startsWith("http:"))) {
    warnings.push({
      variable: "CORS_ORIGINS",
      message: "includes http:// origins: use https:// in production",
    });
  }
  return warnings;
}
