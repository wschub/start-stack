/**
 * Comprueba la cookie de sesión de una API generada con `--auth firebase`, ya en marcha y con SESSION_COOKIE_ENABLED=true.
 * Hace lo que haría el servidor de un frontend (Next.js) y mide lo que cuesta consultar a Firebase en cada petición.
 *
 *   CHECK_EMAIL=… CHECK_PASSWORD=… node cli/scripts/check-session-cookie.ts --project <carpeta con backend/ y frontend/>
 *
 * La usan la prueba manual (docs/es/prueba-firebase.md) y el e2e con el emulador. Nunca muestra tokens, cookies ni
 * la contraseña. Termina cerrando todas las sesiones de esa cuenta. Con `--slow` espera además 5 minutos y medio.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, parseEnv } from "node:util";

const { values: flags } = parseArgs({
  options: { project: { type: "string", default: "." }, slow: { type: "boolean", default: false } },
});
const SAMPLES = 20;
const SLOW_MS = 330_000;

const envOf = (folder: string) =>
  parseEnv(readFileSync(join(flags.project, folder, ".env"), "utf8"));
const backend = envOf("backend");
const frontend = envOf("frontend");

function required(name: string, value: string | undefined): string {
  if (value) return value;
  console.error(`Missing ${name}.`);
  process.exit(1);
}

const api = required("VITE_API_URL in frontend/.env", frontend["VITE_API_URL"]);
const apiKey = required("VITE_FIREBASE_API_KEY", frontend["VITE_FIREBASE_API_KEY"]);
const origin = required("CORS_ORIGINS in backend/.env", backend["CORS_ORIGINS"]?.split(",")[0]);
const email = required("CHECK_EMAIL", process.env["CHECK_EMAIL"]);
const password = required("CHECK_PASSWORD", process.env["CHECK_PASSWORD"]);
const emulator = backend["FIREBASE_AUTH_EMULATOR_HOST"];
const ttlSeconds = Number(backend["SESSION_COOKIE_TTL_SECONDS"] ?? 432_000);

let failed = 0;
function check(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  const detail = ok ? "" : ` (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail}`);
}

async function signIn(): Promise<string> {
  const google = emulator ? `http://${emulator}/` : "https://";
  const url = `${google}identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = (await res.json()) as { idToken?: string; error?: { message?: string } };
  if (!body.idToken) {
    console.error(`Firebase did not sign in: ${body.error?.message ?? res.status}`);
    process.exit(1);
  }
  return body.idToken;
}

type Headers = Record<string, string>;
interface Answer {
  status: number;
  code: string | undefined;
  setCookie: string;
  ms: number;
}

async function call(
  method: string,
  path: string,
  headers: Headers,
  body?: object,
): Promise<Answer> {
  const started = performance.now();
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const ms = performance.now() - started;
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as { code?: string };
  return {
    status: res.status,
    code: json.code,
    setCookie: res.headers.getSetCookie()[0] ?? "",
    ms,
  };
}

const CSRF = { "x-csrf-protection": "1", origin };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const cookieHeader = (value: string) => ({ cookie: `__session=${value}` });
const valueOf = (setCookie: string) => /^__session=([^;]*)/.exec(setCookie)?.[1] ?? "";
const seen = ({ status, code }: Answer) => (code === undefined ? [status] : [status, code]);
const me = (headers: Headers) => call("GET", "/auth/me", headers);

async function openSession(idToken: string): Promise<{ value: string; answer: Answer }> {
  const answer = await call("POST", "/auth/session", bearer(idToken));
  return { value: valueOf(answer.setCookie), answer };
}

async function measure(name: string, headers: Headers): Promise<void> {
  const times: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) times.push((await me(headers)).ms);
  times.sort((a, b) => a - b);
  const at = (part: number) => `${Math.round(times[Math.ceil(SAMPLES * part) - 1] ?? 0)} ms`;
  console.log(`     ${name}: median ${at(0.5)}, p95 ${at(0.95)}, max ${at(1)}`);
}

const idToken = await signIn();
const { value: session, answer: opened } = await openSession(idToken);
check("POST /auth/session opens the session", seen(opened), [201]);
if (session === "") {
  console.error(
    "There is no session cookie: the other checks need it. Is SESSION_COOKIE_ENABLED=true?",
  );
  process.exit(1);
}
const attributes = opened.setCookie.split("; ").slice(1);
check(
  "the cookie is HttpOnly, SameSite=Lax, for the whole site and without Domain",
  [
    attributes.includes("HttpOnly"),
    attributes.includes("SameSite=Lax"),
    attributes.includes("Path=/"),
    attributes.some((attribute) => attribute.startsWith("Domain")),
  ],
  [true, true, true, false],
);

check("the cookie identifies the user", seen(await me(cookieHeader(session))), [200]);
check(
  "an invalid Bearer is not replaced by a valid cookie",
  seen(await me({ ...cookieHeader(session), ...bearer("nope") })).slice(0, 1),
  [401],
);
check("an ID token is not a cookie", seen(await me(cookieHeader(idToken))), [
  401,
  "INVALID_SESSION",
]);
check("a cookie is not an ID token", seen(await me(bearer(session))).slice(0, 1), [401]);
if (emulator) {
  console.log("skip a tampered cookie: the emulator does not sign them");
} else {
  const [header, payload, signature = ""] = session.split(".");
  const tampered = [header, payload, (signature.startsWith("A") ? "B" : "A") + signature.slice(1)];
  check("a tampered cookie is rejected", seen(await me(cookieHeader(tampered.join(".")))), [
    401,
    "INVALID_SESSION",
  ]);
}

// Un perfil sin cambios: comprueba quién puede escribir sin modificar nada.
const write = (headers: Headers) =>
  call("PATCH", "/auth/me", { ...cookieHeader(session), ...headers }, {});
check("a write without the CSRF header is rejected", seen(await write({ origin })), [
  403,
  "CSRF_HEADER_MISSING",
]);
check(
  "a write from another origin is rejected",
  seen(await write({ ...CSRF, origin: "https://evil.example.com" })),
  [403, "ORIGIN_NOT_ALLOWED"],
);
const written = await write(CSRF);
check(
  "a write from the front end passes the CSRF check",
  [401, 403].includes(written.status),
  false,
);

const left = await call("POST", "/auth/logout", { ...cookieHeader(session), ...CSRF });
check(
  "logout deletes the cookie of this browser",
  [left.status, valueOf(left.setCookie)],
  [204, ""],
);
check("…and a copy of it still works", seen(await me(cookieHeader(session))), [200]);

console.log(`\nGET /auth/me, ${SAMPLES} requests each (the difference is the call to Firebase):`);
await me(bearer(idToken));
await measure("Bearer", bearer(idToken));
await measure("cookie", cookieHeader(session));
console.log();

if (flags.slow) {
  console.log("Waiting 5 and a half minutes…");
  await sleep(SLOW_MS);
  check("an old sign-in does not open a session", seen((await openSession(idToken)).answer), [
    401,
    "RECENT_SIGN_IN_REQUIRED",
  ]);
  if (ttlSeconds * 1000 < SLOW_MS) {
    check("an expired cookie is rejected", seen(await me(cookieHeader(session))), [
      401,
      "SESSION_EXPIRED",
    ]);
  } else {
    console.log("skip an expired cookie: it needs SESSION_COOKIE_TTL_SECONDS=300");
  }
}

// Firebase compara segundos enteros: lo revocado en el mismo segundo del inicio de sesión seguiría valiendo.
const { value: first } = await openSession(await signIn());
const { value: second } = await openSession(await signIn());
await sleep(1_100);
const all = await call("POST", "/auth/logout-all", { ...cookieHeader(first), ...CSRF });
check("logout-all ends every session", seen(all), [204]);
check("…the one that asked for it", seen(await me(cookieHeader(first))), [401, "INVALID_SESSION"]);
check("…and the others", seen(await me(cookieHeader(second))), [401, "INVALID_SESSION"]);

console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} checks failed.`);
process.exitCode = failed === 0 ? 0 : 1;
