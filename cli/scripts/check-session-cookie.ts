/**
 * Comprueba la cookie de sesión de una API generada con `--auth firebase`, ya en marcha y con SESSION_COOKIE_ENABLED=true.
 * Hace lo que haría el servidor de un frontend (Next.js) y mide lo que cuesta consultar a Firebase en cada petición. Si el
 * proyecto tiene la web de Next.js, que también debe estar en marcha, repite lo importante a través de ella.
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

/** La dirección de la web de Next.js; `undefined` con React, que no usa la cookie. */
const web = frontend["APP_ORIGIN"];
const names = web
  ? { api: "API_URL", key: "FIREBASE_WEB_API_KEY" }
  : { api: "VITE_API_URL", key: "VITE_FIREBASE_API_KEY" };
const api = required(`${names.api} in frontend/.env`, frontend[names.api]);
const apiKey = required(`${names.key} in frontend/.env`, frontend[names.key]);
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
  /** A dónde redirige. */
  location: string;
  text: string;
  ms: number;
}

async function call(
  method: string,
  path: string,
  headers: Headers,
  body?: object,
  base = api,
): Promise<Answer> {
  const started = performance.now();
  const res = await fetch(`${base}${path}`, {
    method,
    redirect: "manual",
    headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => {
    console.error(`Cannot reach ${base}. Is it running?`);
    process.exit(1);
  });
  const text = await res.text();
  const ms = performance.now() - started;
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as { code?: string };
  return {
    status: res.status,
    code: json.code,
    setCookie: res.headers.getSetCookie().find((cookie) => cookie.startsWith("__session=")) ?? "",
    location: res.headers.get("location") ?? "",
    text,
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

async function measure(name: string, request: () => Promise<Answer>): Promise<void> {
  const times: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) times.push((await request()).ms);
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
const COOKIE_RULES = "is HttpOnly, SameSite=Lax, for the whole site and without Domain";
function checkCookie(name: string, setCookie: string): void {
  const attributes = setCookie.split("; ").slice(1);
  const actual = [
    attributes.includes("HttpOnly"),
    attributes.includes("SameSite=Lax"),
    attributes.includes("Path=/"),
    attributes.some((attribute) => attribute.startsWith("Domain")),
  ];
  check(`${name} ${COOKIE_RULES}`, actual, [true, true, true, false]);
}
checkCookie("the cookie", opened.setCookie);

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
/** La misma cookie con la firma cambiada. El emulador no firma: con él no hay nada que falsificar. */
function tamper(value: string): string {
  const [header, payload, signature = ""] = value.split(".");
  return [header, payload, (signature.startsWith("A") ? "B" : "A") + signature.slice(1)].join(".");
}
if (emulator) {
  console.log("skip a tampered cookie: the emulator does not sign them");
} else {
  check("a tampered cookie is rejected", seen(await me(cookieHeader(tamper(session)))), [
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
await measure("Bearer", () => me(bearer(idToken)));
await measure("cookie", () => me(cookieHeader(session)));
console.log();

const usersPage = (base: string, value: string) =>
  call("GET", "/users", cookieHeader(value), undefined, base);
/** Lleva a la entrada, y en la respuesta no va ningún dato. */
const toLogin = ({ status, location, text }: Answer) => [
  status,
  location.replace(web ?? "", ""),
  text.includes(email),
];
const LOGIN = [307, "/login?from=%2Fusers", false];

/** A través de Next.js: lo que hace el navegador, sin navegador. */
async function checkWeb(base: string): Promise<void> {
  const browser = { "x-csrf-protection": "1", origin: base };
  const page = (path: string, value: string) =>
    call("GET", path, cookieHeader(value), undefined, base);
  const post = (path: string, headers: Headers) => call("POST", path, headers, undefined, base);
  const open = async () => {
    const answer = await post("/api/auth/session", { ...browser, ...bearer(await signIn()) });
    return { value: valueOf(answer.setCookie), answer };
  };

  console.log(`Through Next.js, ${base}:`);
  const { value, answer } = await open();
  check("the web app opens the session", seen(answer), [201]);
  checkCookie("its cookie", answer.setCookie);
  const profile = await page("/profile", value);
  check(
    "a protected page shows the user",
    [profile.status, profile.text.includes(email)],
    [200, true],
  );

  const users = (cookie: string) => usersPage(base, cookie);
  check("without a session, /users goes to the login page", toLogin(await users("")), LOGIN);

  // El nombre que ya tiene: comprueba quién puede escribir sin modificar nada.
  const { user } = JSON.parse((await me(cookieHeader(value))).text) as {
    user: { firstName: string };
  };
  const rename = (cookie: string, headers: Headers) =>
    call(
      "PATCH",
      "/api/auth/me",
      { ...cookieHeader(cookie), ...headers },
      { firstName: user.firstName },
      base,
    );
  if (emulator) {
    console.log("skip a forged cookie: the emulator does not sign them");
  } else {
    const forged = tamper(value);
    check("with a forged cookie, /users shows no data", toLogin(await users(forged)), LOGIN);
    check("…and a write is rejected", seen(await rename(forged, browser)), [
      401,
      "INVALID_SESSION",
    ]);
  }
  check(
    "a write without the CSRF header is rejected",
    seen(await rename(value, { origin: base })),
    [403, "CSRF_HEADER_MISSING"],
  );
  check(
    "a write from another origin is rejected",
    seen(await rename(value, { ...browser, origin: "https://evil.example.com" })),
    [403, "ORIGIN_NOT_ALLOWED"],
  );
  check("a write from the web app is accepted", seen(await rename(value, browser)), [200]);
  check(
    "/api only has the routes of the web app",
    seen(await call("GET", "/api/health/ready", cookieHeader(value), undefined, base)),
    [404, "NOT_FOUND"],
  );

  console.log(
    `\nPages through Next.js, ${SAMPLES} requests each (only npm run build + npm start counts):`,
  );
  for (const path of ["/profile", "/"]) {
    await page(path, value);
    await measure(path, () => page(path, value));
  }
  console.log();

  const other = await open();
  await sleep(1_100);
  const all = await post("/api/auth/logout-all", { ...cookieHeader(value), ...browser });
  check("logout-all ends every session", [all.status, valueOf(all.setCookie)], [204, ""]);
  check("…and the others go to the login page", toLogin(await users(other.value)), LOGIN);

  const last = await open();
  const out = await post("/api/auth/logout", { ...cookieHeader(last.value), ...browser });
  check(
    "logout deletes the cookie of this browser",
    [out.status, valueOf(out.setCookie)],
    [204, ""],
  );
  console.log();
}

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
    if (web) {
      const expired = toLogin(await usersPage(web, session));
      check("…and Next.js goes to the login page", expired, LOGIN);
    }
  } else {
    console.log("skip an expired cookie: it needs SESSION_COOKIE_TTL_SECONDS=300");
  }
}

// Después de la espera: cierra todas las sesiones de la cuenta.
if (web) await checkWeb(web);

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
