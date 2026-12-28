import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Answer,
  fakeApi,
  navigate,
  type Received,
  type Reply,
  send,
  startWeb,
  type Web,
} from "./harness";

const SECRET = "secreto-compartido-0123456789-abcdefghijklmnop";
const ID_TOKEN = "eyJ-id-token.canary.firma";
const BODY = "cuerpo-canary-de-la-peticion";

const person = (name: string) => ({
  user: {
    publicId: name,
    email: `${name}@example.com`,
    firstName: name,
    lastName: "Prueba",
    countryDefault: null,
    mobilePhone: null,
    locale: "es",
    status: "ACTIVE",
    createdAt: "2026-01-02T03:04:05.000Z",
  },
  roles: [`rol-de-${name}`],
  permissions: name === "nadie" ? [] : ["users:read", "roles:read"],
});

const sessionOf = ({ headers }: Received) => /__session=([^;]+)/.exec(headers.cookie ?? "")?.[1];
const total = (name: string) => 1000 + [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0);

/** Cada cookie es el nombre de una persona. Tarda un rato distinto cada vez, para que las respuestas se crucen. */
function api(request: Received): Reply {
  const name = sessionOf(request);
  const delay = Math.random() * 30;
  if (request.url === "/auth/session") {
    return {
      status: 201,
      body: { expiresAt: "2030-01-01T00:00:00.000Z" },
      headers: { "Set-Cookie": ["__session=ana; Path=/; HttpOnly; SameSite=Lax"] },
    };
  }
  if (request.url === "/auth/logout") return { status: 204 };
  if (name === "cookie-canary") return api({ ...request, headers: { cookie: "__session=ana" } });
  if (name === "caducada") return { status: 401, body: { code: "INVALID_SESSION" } };
  if (name === "inactiva") return { status: 403, body: { code: "ACCOUNT_INACTIVE" } };
  const failing = /^falla-(\d+)$/.exec(name ?? "")?.[1];
  if (failing) return { status: Number(failing), body: { code: "FALLO" } };
  if (!name) return { status: 401, body: { code: "UNAUTHENTICATED" } };
  if (request.url === "/auth/me") return { status: 200, body: person(name), delay };
  return { status: 200, body: { data: [], meta: { total: total(name) } }, delay };
}

const as = (name: string, extra: Record<string, string> = {}) => ({
  cookie: `__session=${name}; language=es`,
  ...extra,
});
const noStore = ({ headers }: Answer) => headers["cache-control"];

let backend: Awaited<ReturnType<typeof fakeApi>>;
let web: Web;
/** La misma web detrás de un proxy (un salto) y con una API que no existe. */
let proxied: Web;
let orphan: Web;

beforeAll(async () => {
  backend = await fakeApi(api);
  const base = {
    API_URL: backend.url,
    CLIENT_IP_HOPS: "0",
    PROXY_SECRET: SECRET,
    FIREBASE_WEB_API_KEY: "clave-publica",
    FIREBASE_WEB_AUTH_DOMAIN: "demo.firebaseapp.com",
    FIREBASE_WEB_PROJECT_ID: "demo",
  };
  const dead = await fakeApi(api);
  await dead.close();
  [web, proxied, orphan] = await Promise.all([
    startWeb(base),
    startWeb({ ...base, CLIENT_IP_HOPS: "1" }),
    startWeb({ ...base, API_URL: dead.url, CLIENT_IP_HOPS: "1" }),
  ]);
});

afterAll(async () => {
  await Promise.all([web, proxied, orphan].map((server) => server?.stop()));
  await backend?.close();
});

beforeEach(() => {
  backend.received.length = 0;
});

const post = (server: Web, path: string, headers: Record<string, string> = {}) =>
  send(server.url, path, {
    method: "POST",
    headers: {
      origin: server.url,
      "x-csrf-protection": "1",
      authorization: `Bearer ${ID_TOKEN}`,
      ...headers,
    },
    body: BODY,
  });

describe("páginas protegidas", () => {
  it.each(["/", "/profile", "/no-existe"])("sin sesión, %s lleva a la entrada", async (path) => {
    // `Host` falsificado: la dirección a la que se va es la configurada.
    const answer = await send(web.url, path, {
      headers: { host: "evil.com", "x-forwarded-host": "evil.com" },
    });
    expect(answer.status).toBe(307);
    expect(answer.headers.location).toMatch(/^(http:\/\/127\.0\.0\.1:\d+)?\/login/);
    expect(answer.headers.location).not.toContain("evil");
    expect(backend.received).toEqual([]);
  });

  it("con sesión se ven, y la API se consulta una sola vez por página para saber quién es", async () => {
    const home = await send(web.url, "/", { headers: as("ana") });
    expect(home.status).toBe(200);
    expect(home.body).toContain("ana@example.com");
    expect(home.body).toContain(total("ana").toLocaleString("es"));
    expect(backend.received.filter(({ url }) => url === "/auth/me")).toHaveLength(1);
    expect(backend.received).toHaveLength(5);
  });

  it("sin permisos no se piden los indicadores", async () => {
    const home = await send(web.url, "/", { headers: as("nadie") });
    expect(home.body).toContain("Tu cuenta aún no tiene permisos");
    expect(backend.received.map(({ url }) => url)).toEqual(["/auth/me"]);
  });

  it.each([
    ["caducada", "Tu sesión ha terminado"],
    ["inactiva", "Esta cuenta está inactiva"],
  ])("una cookie %s lleva a la entrada, sin bucle, y explica por qué", async (name, text) => {
    const page = await send(web.url, "/profile", { headers: as(name) });
    expect(page.status).toBe(307);
    expect(page.headers.location).toBe("/login?from=%2Fprofile");

    const login = await send(web.url, "/login?from=%2Fprofile", { headers: as(name) });
    expect(login.status).toBe(200);
    expect(login.body).toContain(text);
  });

  it.each(["500", "502", "503", "429", "sin conexión"])(
    "si la API falla (%s) se dice, sin echar a la persona ni tocar su cookie",
    async (failure) => {
      const offline = failure === "sin conexión";
      for (const path of ["/", "/profile"]) {
        const page = await send((offline ? orphan : web).url, path, {
          headers: as(offline ? "ana" : `falla-${failure}`),
        });
        expect(page.status).toBe(500);
        expect(page.headers.location).toBeUndefined();
        expect(page.headers["set-cookie"]).toBeUndefined();
      }
    },
  );

  it("una cookie que no es un token ni se envía a la API", async () => {
    const page = await send(web.url, "/", { headers: { cookie: "__session=%0d%0aX: 1" } });
    expect(page.headers.location).toBe("/login");
    expect(backend.received).toEqual([]);
  });
});

describe("destino tras entrar", () => {
  it.each([
    ["%2Fprofile", "/profile"],
    ["%2F%2Fevil.com", "/"],
    ["//evil.com", "/"],
    ["/%5Cevil.com", "/"],
    ["https://evil.com", "/"],
    ["%2F%252Fevil.com", "/"],
    ["%2F%09%2Fevil.com", "/"],
    ["/.//evil.com", "/"],
    ["/profile&from=//evil.com", "/"],
  ])("from=%s → %s", async (from, expected) => {
    const answer = await send(web.url, `/login?from=${from}`, { headers: as("ana") });
    expect(answer.status).toBe(307);
    expect(answer.headers.location).toBe(expected);
  });
});

describe("caché", () => {
  it("no-store en la entrada, en las páginas y en todo /api/auth", async () => {
    const answers = await Promise.all([
      send(web.url, "/login"),
      send(web.url, "/login", { headers: as("caducada") }),
      send(web.url, "/", { headers: as("ana") }),
      send(web.url, "/profile", { headers: as("ana") }),
      send(web.url, "/profile"),
      post(web, "/api/auth/session"),
      post(web, "/api/auth/session", { origin: "https://evil.com" }),
      post(web, "/api/auth/session", { authorization: "" }),
      post(web, "/api/auth/logout", as("ana")),
      send(web.url, "/api/auth/session"),
      send(web.url, "/api/auth/session", { method: "OPTIONS" }),
      send(web.url, "/api/auth/me"),
      post(orphan, "/api/auth/session"),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([
      200, 200, 200, 200, 307, 201, 403, 401, 204, 405, 405, 404, 502,
    ]);
    for (const answer of answers) expect(noStore(answer)).toContain("no-store");
  });

  it("personas distintas a la vez no se mezclan, ni en páginas ni en datos de navegación", async () => {
    const people = ["ana", "bob", "eva", "leo"];
    const visits = Array.from({ length: 80 }, (_, i) => ({
      name: people[i % people.length] as string,
      path: i % 3 === 0 ? "/profile" : "/",
      // Lo que pide el router al navegar, en vez del HTML entero.
      rsc: i % 2 === 0,
    }));
    const answers = await Promise.all(
      visits.map(({ name, path, rsc }) =>
        (rsc ? navigate : send)(web.url, path, { headers: as(name) }),
      ),
    );
    for (const [i, { name, path }] of visits.entries()) {
      const { body } = answers[i] as Answer;
      expect(body).toContain(`${name}@example.com`);
      if (path === "/") expect(body).toContain(total(name).toLocaleString("es"));
      for (const other of people.filter((candidate) => candidate !== name)) {
        expect(body).not.toContain(`${other}@example.com`);
        expect(body).not.toContain(`rol-de-${other}`);
      }
    }
  });

  it("el idioma tampoco se mezcla", async () => {
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        send(web.url, "/profile", {
          headers: { cookie: `__session=ana; language=${i % 2 === 0 ? "es" : "en"}` },
        }),
      ),
    );
    for (const [i, { body }] of answers.entries()) {
      expect(body).toContain(i % 2 === 0 ? "Los datos de tu cuenta" : "Your account");
      expect(body).toContain(`<html lang="${i % 2 === 0 ? "es" : "en"}"`);
    }
  });
});

describe("IP real", () => {
  const forwarded = { "x-forwarded-for": "6.6.6.6, 203.0.113.5", "x-client-ip": "6.6.6.6" };

  it("con 0 saltos no se envía ninguna, ni el secreto", async () => {
    await send(web.url, "/profile", { headers: as("ana", forwarded) });
    await post(web, "/api/auth/session", forwarded);

    expect(backend.received).toHaveLength(2);
    for (const { headers } of backend.received) {
      expect(headers["x-client-ip"]).toBeUndefined();
      expect(headers["x-proxy-secret"]).toBeUndefined();
      expect(headers["x-forwarded-for"]).toBeUndefined();
    }
  });

  it("con 1 salto, la que añadió el proxy; la inventada se ignora", async () => {
    await send(proxied.url, "/profile", { headers: as("ana", forwarded) });
    await post(proxied, "/api/auth/session", forwarded);

    expect(backend.received).toHaveLength(2);
    for (const { headers } of backend.received) {
      expect(headers["x-client-ip"]).toBe("203.0.113.5");
      expect(headers["x-proxy-secret"]).toBe(SECRET);
      expect(headers["x-forwarded-for"]).toBeUndefined();
    }
  });
});

describe("secretos", () => {
  it("ninguna respuesta los lleva; la cookie solo viaja en su Set-Cookie", async () => {
    const answers = await Promise.all([
      send(proxied.url, "/login"),
      send(proxied.url, "/", { headers: as("cookie-canary") }),
      navigate(proxied.url, "/", { headers: as("cookie-canary") }),
      post(proxied, "/api/auth/session"),
      post(orphan, "/api/auth/session"),
    ]);
    for (const { headers, body } of answers) {
      const all = JSON.stringify(headers) + body;
      for (const value of [SECRET, ID_TOKEN, backend.url, BODY]) expect(all).not.toContain(value);
      expect(body).not.toContain("__session");
      expect(body).not.toContain("cookie-canary");
    }
    expect(answers[1]?.body).toContain("ana@example.com");
    expect(answers[2]?.body).toContain("ana@example.com");
  });

  it("el proceso no registra Authorization, cookies ni cuerpos, tampoco si la API falla", async () => {
    for (const server of [web, orphan]) {
      await post(server, "/api/auth/session", { cookie: "__session=cookie-canary" });
      await post(server, "/api/auth/logout", { cookie: "__session=cookie-canary" });
    }
    await send(orphan.url, "/profile", { headers: { cookie: "__session=cookie-canary" } });
    await expect.poll(() => orphan.output()).toContain('"path":"/auth/me"');

    expect(orphan.output()).toContain(
      '"path":"/auth/session","reason":"network","code":"ECONNREFUSED"',
    );
    for (const server of [web, proxied, orphan]) {
      for (const canary of [ID_TOKEN, "Bearer", "cookie-canary", "__session", BODY, SECRET]) {
        expect(server.output()).not.toContain(canary);
      }
    }
  });

  it("tampoco en desarrollo, que registra más", async () => {
    const dev = await startWeb(
      { API_URL: new URL(orphan.url).origin, CLIENT_IP_HOPS: "1", PROXY_SECRET: SECRET },
      "dev",
    );
    try {
      await post(dev, "/api/auth/session", { cookie: "__session=cookie-canary" });
      await send(dev.url, "/profile", { headers: { cookie: "__session=cookie-canary" } });
      await expect.poll(() => dev.output()).toContain("/api/auth/session");
      for (const canary of [ID_TOKEN, "Bearer", "cookie-canary", BODY, SECRET]) {
        expect(dev.output()).not.toContain(canary);
      }
    } finally {
      await dev.stop();
    }
    // `next dev` escribe este archivo en el proyecto si no se le dice que no.
    expect(existsSync(join(import.meta.dirname, "../../AGENTS.md"))).toBe(false);
  });
});

describe("arranque y cabeceras", () => {
  it("con la configuración mal el proceso termina, y dice qué variable es sin enseñar su valor", async () => {
    const short = "secreto-corto-canary";
    const failure = await startWeb({ API_URL: backend.url, PROXY_SECRET: short }).then(
      async (server) => {
        await server.stop();
        return "siguió en marcha";
      },
      (error: Error) => error.message,
    );
    expect(failure).toContain("PROXY_SECRET must be at least 32 random bytes");
    expect(failure).not.toContain(short);
  });

  it("nadie puede incrustar la web, y no dice con qué está hecha", async () => {
    const { headers } = await send(web.url, "/login");
    expect(headers).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    });
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});
