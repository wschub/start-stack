import { createHash } from "node:crypto";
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

const SEARCH = "busqueda-canary";
const PERMISSIONS: Record<string, string[]> = {
  nadie: [],
  sinroles: ["users:read"],
  gestora: ["roles:read", "roles:manage"],
  lenta: ["users:read", "roles:read", "roles:manage", "settings:read", "settings:manage"],
  ajustadora: ["settings:read", "settings:manage", "roles:read"],
  lectora: ["settings:read", "roles:read"],
  todo: [
    "users:read",
    "users:manage",
    "roles:read",
    "roles:manage",
    "settings:read",
    "settings:manage",
  ],
  revocada: ["users:read", "roles:read", "settings:read"],
  terminada: ["users:read", "roles:read", "settings:read"],
};

/** Una página de usuarios, con datos que la tabla no usa. */
const usersOf = (name: string) => [
  {
    ...person(name).user,
    email: `contacto-de-${name}@example.com`,
    mobilePhone: "telefono-canary",
    roles: [`rol-de-${name}`],
  },
];

const rolesOf = (name: string) => [
  {
    publicId: "rol-1",
    name: `lista-de-${name}`,
    description: null,
    isSystem: false,
    permissions: ["users:read"],
    userCount: 1,
    createdAt: "2026-01-02T03:04:05.000Z",
    updatedAt: "2031-12-31T03:04:05.000Z",
  },
];
const CATALOG = [
  { module: "users", permissions: [{ key: "users:read", label: "etiqueta-del-catalogo" }] },
];

const settingsOf = (name: string) => [
  {
    key: "default_role",
    group: "registration",
    type: "role",
    value: null,
    default: "defecto-canary",
    source: "db",
    label: `ajuste-de-${name}`,
    description: "",
    updatedAt: "2026-01-02T03:04:05.000Z",
    updatedBy: { publicId: "id-interno-canary", email: "quien@example.com" },
  },
  // Un interruptor: lleva un control nativo oculto, con su atributo `style`.
  ...(name === "todo"
    ? [
        {
          key: "public_registration",
          group: "registration",
          type: "boolean",
          value: true,
          default: true,
          source: "default",
          label: "Registro",
          description: "",
          updatedAt: null,
          updatedBy: null,
        },
      ]
    : []),
];
/** Para elegir el rol por defecto solo vale el primero. */
const CHOICES = [
  { publicId: "c1", name: "rol-elegible", isSystem: false, permissions: ["users:read"] },
  { publicId: "c2", name: "rol-que-escribe", isSystem: false, permissions: ["users:manage"] },
  { publicId: "c3", name: "rol-de-sistema", isSystem: true, permissions: [] },
];

/** El nombre que se puso cada persona al editar su perfil. */
const renamed = new Map<string, string>();

const person = (name: string) => ({
  user: {
    publicId: name,
    email: `${name}@example.com`,
    firstName: renamed.get(name) ?? name,
    lastName: "Prueba",
    countryDefault: null,
    mobilePhone: null,
    locale: name.startsWith("english") ? "en" : "es",
    status: "ACTIVE",
    createdAt: "2026-01-02T03:04:05.000Z",
  },
  roles: [`rol-de-${name}`],
  permissions: PERMISSIONS[name] ?? ["users:read", "roles:read"],
});

const sessionOf = ({ headers }: Received) => /__session=([^;]+)/.exec(headers.cookie ?? "")?.[1];
const total = (name: string) => 1000 + [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0);

/** Si el registro público está abierto. */
let open = true;

/** Cada cookie es el nombre de una persona. Tarda un rato distinto cada vez, para que las respuestas se crucen. */
function api(request: Received): Reply {
  const name = sessionOf(request);
  const delay = name === "lenta" ? 400 : Math.random() * 30;
  if (request.url === "/auth/session") {
    return {
      status: 201,
      body: { expiresAt: "2030-01-01T00:00:00.000Z" },
      headers: {
        "Set-Cookie": [
          // El ID token `entra-X` es de la persona X.
          `__session=${/^Bearer entra-(\w+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "ana"}; Path=/; HttpOnly; SameSite=Lax`,
        ],
      },
    };
  }
  if (request.url === "/auth/logout") return { status: 204 };
  if (request.url === "/auth/register") return { status: 201, body: { user: {} } };
  if (request.url === "/auth/config") {
    return { status: 200, body: { authProvider: "firebase", publicRegistration: open } };
  }
  if (name === "cookie-canary") return api({ ...request, headers: { cookie: "__session=ana" } });
  if (name === "caducada") return { status: 401, body: { code: "INVALID_SESSION" } };
  if (name === "inactiva") return { status: 403, body: { code: "ACCOUNT_INACTIVE" } };
  const failing = /^falla-(\d+)$/.exec(name ?? "")?.[1];
  if (failing) return { status: Number(failing), body: { code: "FALLO" } };
  if (!name) return { status: 401, body: { code: "UNAUTHENTICATED" } };
  if (request.url === "/auth/me" && request.method === "PATCH") {
    renamed.set(name, (JSON.parse(request.body) as { firstName: string }).firstName);
    return { status: 200, body: { user: {} }, delay };
  }
  if (request.url === "/auth/me") return { status: 200, body: person(name), delay };
  if (request.url === "/settings") {
    const late = { revocada: 403, terminada: 401 }[name];
    if (late) return { status: late, body: { code: "FALLO" } };
    return { status: 200, body: { data: settingsOf(name) }, delay };
  }
  if (request.url === "/roles?page=1&pageSize=100&sort=name") {
    return { status: 200, body: { data: CHOICES, meta: { total: 3 } }, delay };
  }
  if (request.url === "/permissions") {
    return { status: 200, body: { groups: CATALOG }, delay };
  }
  if (/^\/(users|roles)\?page=\d+&pageSize=20/.test(request.url)) {
    // El permiso se quitó entre `/auth/me` y esto; o la API falla solo aquí; o la sesión acaba de terminar.
    const late = { revocada: 403, rota: 500, terminada: 401 }[name];
    if (late) return { status: late, body: { code: "FALLO" } };
    const page = Number(/page=(\d+)/.exec(request.url)?.[1]);
    const meta = { page, pageSize: 20, total: 41, totalPages: 3 };
    return {
      status: 200,
      body: { data: request.url.startsWith("/users") ? usersOf(name) : rolesOf(name), meta },
      delay,
    };
  }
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
  open = true;
  renamed.clear();
  backend.received.length = 0;
});

const post = (
  server: Web,
  path: string,
  headers: Record<string, string> = {},
  body: string = BODY,
) =>
  send(server.url, path, {
    method: "POST",
    headers: {
      origin: server.url,
      "x-csrf-protection": "1",
      authorization: `Bearer ${ID_TOKEN}`,
      ...headers,
    },
    body,
  });

const PROFILE = { firstName: "Nombre-canary", lastName: "Prueba", locale: "es" };
const register = (server: Web, headers: Record<string, string> = {}, body?: string) =>
  post(
    server,
    "/api/auth/register",
    { "content-type": "application/json", ...headers },
    body ?? JSON.stringify(PROFILE),
  );

describe("páginas protegidas", () => {
  it.each(["/", "/profile", "/users", "/roles", "/settings", "/no-existe"])(
    "sin sesión, %s lleva a la entrada",
    async (path) => {
      // `Host` falsificado: la dirección a la que se va es la configurada.
      const answer = await send(web.url, path, {
        headers: { host: "evil.com", "x-forwarded-host": "evil.com" },
      });
      expect(answer.status).toBe(307);
      expect(answer.headers.location).toMatch(/^(http:\/\/127\.0\.0\.1:\d+)?\/login/);
      expect(answer.headers.location).not.toContain("evil");
      expect(backend.received).toEqual([]);
    },
  );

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

describe("el idioma del perfil al entrar", () => {
  it("varias personas entran a la vez y cada una recibe el suyo, también en la primera página", async () => {
    const names = Array.from({ length: 24 }, (_, i) => `${i % 2 ? "english" : "spanish"}${i}`);
    await Promise.all(
      names.map(async (name) => {
        const [language, other] = name.startsWith("english") ? ["en", "es"] : ["es", "en"];
        const opened = await post(web, "/api/auth/session", {
          authorization: `Bearer entra-${name}`,
          cookie: `language=${other}`,
          "accept-language": other as string,
        });
        const cookies = [opened.headers["set-cookie"] ?? []].flat().map((c) => c.split(";", 1)[0]);
        expect(cookies).toEqual([`__session=${name}`, `language=${language}`]);
        const home = await send(web.url, "/", {
          headers: { cookie: cookies.join("; "), "accept-language": other as string },
        });
        expect(home.body).toContain(`<html lang="${language}"`);
        expect(home.body).toContain(`${name}@example.com`);
      }),
    );
  });
});

describe("perfil", () => {
  const visit = (name: string, get: typeof send | typeof navigate = send) =>
    get(web.url, "/profile", { headers: as(name) });

  it("basta con tener sesión: sin ningún permiso también se ve, y solo se pregunta quién es", async () => {
    const page = await visit("nadie");
    expect(page.status).toBe(200);
    expect(noStore(page)).toContain("no-store");
    expect(page.body).toContain('value="nadie"');
    expect(page.body).toContain("Guardar cambios");
    expect(backend.received.map(({ url }) => url)).toEqual(["/auth/me"]);
  });

  it("varias personas editan y miran a la vez: cada una ve su nombre nuevo, y solo el suyo", async () => {
    const people = ["ana", "bob", "gestora", "nadie"];
    const edit = (name: string) =>
      send(web.url, "/api/auth/me", {
        method: "PATCH",
        headers: {
          ...as(name),
          origin: web.url,
          "x-csrf-protection": "1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ firstName: `apodo-de-${name}` }),
      });
    /** Como `router.refresh()` y como una recarga, dos veces por persona. */
    const look = () =>
      Promise.all(
        [navigate, send, navigate, send].flatMap((get) =>
          people.map(async (name) => ({ name, body: (await visit(name, get)).body })),
        ),
      );
    const [during, ...edits] = await Promise.all([look(), ...people.map(edit)]);
    expect(edits.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    const after = await look();

    for (const { name, body } of [...during, ...after]) {
      expect(new Set(body.match(/\w+@example\.com/g))).toEqual(new Set([`${name}@example.com`]));
      const others = (body.match(/apodo-de-\w+/g) ?? []).filter((x) => x !== `apodo-de-${name}`);
      expect(others).toEqual([]);
    }
    for (const { name, body } of after) expect(body).toContain(`apodo-de-${name}`);
  });
});

describe("usuarios", () => {
  const visit = (name: string, query = "", server = web) =>
    send(server.url, `/users${query}`, { headers: as(name) });
  const asked = () => backend.received.map(({ url }) => decodeURIComponent(url));

  it("sin permiso: «acceso denegado», sin entrada en el menú y sin pedir ningún dato", async () => {
    for (const get of [send, navigate]) {
      backend.received.length = 0;
      const page = await get(web.url, "/users", { headers: as("nadie") });
      expect(page.body).toContain("403");
      expect(page.body).toContain("Acceso denegado");
      expect(asked()).toEqual(["/auth/me"]);
    }
    expect((await visit("nadie")).body).not.toContain('href="/users"');
    expect((await visit("ana")).body).toContain('href="/users"');
  });

  it("con permiso: primero quién es, y luego usuarios y roles a la vez", async () => {
    const page = await visit("ana");
    expect(page.status).toBe(200);
    expect(noStore(page)).toContain("no-store");
    expect(page.body).toContain("contacto-de-ana@example.com");
    // Lo que la tabla no usa no llega al navegador.
    expect(page.body).not.toContain("telefono-canary");
    expect(asked()[0]).toBe("/auth/me");
    expect(asked().slice(1).sort()).toEqual([
      "/roles?page=1&pageSize=100&sort=name",
      "/users?page=1&pageSize=20",
    ]);
  });

  it("usuarios y roles salen sin esperarse", async () => {
    await visit("lenta");
    const [me, first, second] = backend.received.map(({ at }) => at) as [number, number, number];
    expect(first - me).toBeGreaterThanOrEqual(390);
    expect(second - first).toBeLessThan(300);
  });

  it("sin permiso para leer roles, no se piden", async () => {
    expect((await visit("sinroles")).status).toBe(200);
    expect(asked()).toEqual(["/auth/me", "/users?page=1&pageSize=20"]);
  });

  it("si la API dice que no aunque `/auth/me` dijera que sí, también es «acceso denegado»", async () => {
    const page = await visit("revocada");
    expect(page.status).toBe(200);
    expect(page.body).toContain("Acceso denegado");
    expect((await visit("terminada", "?page=2")).headers.location).toBe(
      "/login?from=%2Fusers%3Fpage%3D2",
    );
  });

  it("a la API llegan solo parámetros conocidos, y de los repetidos el primero", async () => {
    await visit(
      "ana",
      "?page=2&page=9&pageSize=7&sort=email:desc,password:asc&q=ana&filter[status]=ACTIVE&filter[x]=1&otro=1",
    );
    expect(asked()).toContain(
      "/users?page=2&pageSize=20&sort=email:desc&q=ana&filter[status]=ACTIVE",
    );
  });

  it("una página que ya no existe lleva a la última, con sus filtros", async () => {
    const page = await visit("ana", "?page=9&q=ana");
    expect(page.status).toBe(307);
    expect(page.headers.location).toBe("/users?page=3&q=ana");
  });

  it("personas distintas a la vez no se mezclan", async () => {
    const people = ["ana", "bob", "eva", "leo"];
    const names = Array.from({ length: 40 }, (_, i) => people[i % 4] as string);
    const pages = await Promise.all(
      names.map((name, i) =>
        (i % 8 < 4 ? navigate : send)(web.url, "/users", { headers: as(name) }),
      ),
    );
    for (const [i, name] of names.entries()) {
      expect(pages[i]?.body).toContain(`contacto-de-${name}@example.com`);
      for (const other of people.filter((candidate) => candidate !== name)) {
        expect(pages[i]?.body).not.toContain(`contacto-de-${other}`);
      }
    }
  });

  it("lo que se busca no se registra, tampoco si la API falla", async () => {
    const query = `?q=${SEARCH}&filter[role]=${SEARCH}`;
    expect((await visit("ana", query)).status).toBe(200);
    expect((await visit("rota", query)).status).toBe(500);
    expect((await visit("ana", query, orphan)).status).toBe(500);
    await expect.poll(() => web.output()).toContain('"path":"/users"');
    for (const server of [web, orphan]) expect(server.output()).not.toContain(SEARCH);
  });
});

describe("roles", () => {
  const visit = (name: string, query = "", server = web) =>
    send(server.url, `/roles${query}`, { headers: as(name) });
  const asked = () => backend.received.map(({ url }) => decodeURIComponent(url));

  it("sin permiso: «acceso denegado», sin entrada en el menú y sin pedir ningún dato", async () => {
    for (const get of [send, navigate]) {
      backend.received.length = 0;
      const page = await get(web.url, "/roles", { headers: as("sinroles") });
      expect(page.body).toContain("Acceso denegado");
      expect(asked()).toEqual(["/auth/me"]);
    }
    expect((await visit("sinroles")).body).not.toContain('href="/roles"');
    expect((await visit("ana")).body).toContain('href="/roles"');
  });

  it("el catálogo de permisos solo se pide para quien puede editar", async () => {
    const reader = await visit("ana");
    expect(reader.status).toBe(200);
    expect(noStore(reader)).toContain("no-store");
    expect(reader.body).toContain("lista-de-ana");
    expect(reader.body).not.toContain("2031-12-31");
    expect(asked()).toEqual(["/auth/me", "/roles?page=1&pageSize=20"]);

    backend.received.length = 0;
    expect((await visit("gestora")).body).toContain("etiqueta-del-catalogo");
    expect(asked()[0]).toBe("/auth/me");
    expect(asked().slice(1).sort()).toEqual(["/permissions", "/roles?page=1&pageSize=20"]);
  });

  it("roles y catálogo salen sin esperarse", async () => {
    await visit("lenta");
    const [me, first, second] = backend.received.map(({ at }) => at) as [number, number, number];
    expect(first - me).toBeGreaterThanOrEqual(390);
    expect(second - first).toBeLessThan(300);
  });

  it("la API tiene la última palabra", async () => {
    expect((await visit("revocada")).body).toContain("Acceso denegado");
    expect((await visit("terminada", "?q=x")).headers.location).toBe(
      "/login?from=%2Froles%3Fq%3Dx",
    );
  });

  it("solo pasan parámetros conocidos, y lo que se busca no se registra", async () => {
    const query = `?q=${SEARCH}&sort=isSystem:desc,userCount:asc&filter[isSystem]=false&filter[x]=1`;
    expect((await visit("ana", query)).status).toBe(200);
    expect(asked()).toContain(
      `/roles?page=1&pageSize=20&sort=isSystem:desc&q=${SEARCH}&filter[isSystem]=false`,
    );
    expect((await visit("rota", query)).status).toBe(500);
    expect((await visit("ana", query, orphan)).status).toBe(500);
    await expect.poll(() => web.output()).toContain('"path":"/roles"');
    for (const server of [web, orphan]) expect(server.output()).not.toContain(SEARCH);
  });

  it("personas distintas a la vez no se mezclan", async () => {
    const names = Array.from({ length: 24 }, (_, i) => ["ana", "bob", "eva"][i % 3] as string);
    const pages = await Promise.all(
      names.map((name, i) =>
        (i % 6 < 3 ? navigate : send)(web.url, "/roles", { headers: as(name) }),
      ),
    );
    for (const [i, name] of names.entries()) {
      expect(new Set(pages[i]?.body.match(/lista-de-\w+/g))).toEqual(new Set([`lista-de-${name}`]));
    }
  });
});

describe("ajustes", () => {
  const visit = (name: string) => send(web.url, "/settings", { headers: as(name) });
  const asked = () => backend.received.map(({ url }) => url);

  it("sin permiso: «acceso denegado», sin entrada en el menú y sin pedir ningún dato", async () => {
    for (const get of [send, navigate]) {
      backend.received.length = 0;
      const page = await get(web.url, "/settings", { headers: as("ana") });
      expect(page.body).toContain("Acceso denegado");
      expect(asked()).toEqual(["/auth/me"]);
    }
    expect((await visit("ana")).body).not.toContain('href="/settings"');
    expect((await visit("lectora")).body).toContain('href="/settings"');
  });

  it("quien solo mira no pide los roles; quien cambia, solo recibe los que se pueden elegir", async () => {
    const reader = await visit("lectora");
    expect(reader.body).toContain("ajuste-de-lectora");
    expect(noStore(reader)).toContain("no-store");
    expect(reader.body).not.toContain("canary");
    expect(asked()).toEqual(["/auth/me", "/settings"]);

    backend.received.length = 0;
    const { body } = await visit("ajustadora");
    expect(asked().slice(1).sort()).toEqual(["/roles?page=1&pageSize=100&sort=name", "/settings"]);
    expect(body).toContain("rol-elegible");
    expect(body).not.toContain("rol-que-escribe");
    expect(body).not.toContain("rol-de-sistema");
  });

  it("ajustes y roles salen sin esperarse", async () => {
    await visit("lenta");
    const [me, first, second] = backend.received.map(({ at }) => at) as [number, number, number];
    expect(first - me).toBeGreaterThanOrEqual(390);
    expect(second - first).toBeLessThan(300);
  });

  it("la API tiene la última palabra", async () => {
    expect((await visit("revocada")).body).toContain("Acceso denegado");
    expect((await visit("terminada")).headers.location).toBe("/login?from=%2Fsettings");
  });

  it("personas distintas a la vez no se mezclan", async () => {
    const names = Array.from({ length: 24 }, (_, i) => (i % 2 ? "lectora" : "ajustadora"));
    const pages = await Promise.all(
      names.map((name, i) =>
        (i % 4 < 2 ? navigate : send)(web.url, "/settings", { headers: as(name) }),
      ),
    );
    for (const [i, name] of names.entries()) {
      expect(new Set(pages[i]?.body.match(/ajuste-de-\w+/g))).toEqual(
        new Set([`ajuste-de-${name}`]),
      );
    }
  });
});

describe("registrarse y recuperar la contraseña", () => {
  it("se ven sin sesión; con ella llevan al inicio", async () => {
    for (const [path, text] of [
      ["/register", "Crea tu cuenta"],
      ["/forgot-password", "Recupera tu contraseña"],
    ] as const) {
      const language = { cookie: "language=es" };
      const page = await send(web.url, path, { headers: language });
      expect(page.status).toBe(200);
      expect(page.body).toContain(text);
      expect(noStore(page)).toContain("no-store");

      const signedIn = await send(web.url, path, { headers: as("ana") });
      expect([signedIn.status, signedIn.headers.location]).toEqual([307, "/"]);
      // Con una cookie que ya no vale, se puede usar.
      expect((await send(web.url, path, { headers: as("caducada") })).status).toBe(200);
    }
  });

  it("con el registro cerrado, o sin poder saberlo, ni enlace ni formulario", async () => {
    const language = { cookie: "language=es" };
    expect((await send(web.url, "/login", { headers: language })).body).toContain("Crea una");
    open = false;
    for (const server of [web, orphan]) {
      const login = await send(server.url, "/login", { headers: language });
      expect(login.status).toBe(200);
      expect(login.body).not.toContain("Crea una");
      const page = await send(server.url, "/register");
      expect([page.status, page.headers.location]).toEqual([307, "/login"]);
    }
  });

  it("a la API llega solo el perfil validado, con el Bearer y sin la cookie", async () => {
    const answer = await register(web, { cookie: "__session=cookie-canary" });

    expect(answer.status).toBe(201);
    expect(noStore(answer)).toContain("no-store");
    expect(answer.headers["set-cookie"]).toBeUndefined();
    expect(backend.received).toHaveLength(1);
    const [{ url, body, headers }] = backend.received as [Received];
    expect([url, body]).toEqual(["/auth/register", JSON.stringify(PROFILE)]);
    expect(headers["content-type"]).toBe("application/json");
    expect(headers.authorization).toBe(`Bearer ${ID_TOKEN}`);
    expect(headers.cookie).toBeUndefined();
  });

  it("lo que no cumple no llega a la API", async () => {
    const big = JSON.stringify({ ...PROFILE, firstName: "x".repeat(5000) });
    const answers = await Promise.all([
      register(web, { "content-type": "text/plain" }),
      register(web, { "content-type": "application/x-www-form-urlencoded" }, "firstName=Ana"),
      register(web, { "content-encoding": "gzip" }),
      register(web, {}, big),
      // Por trozos, sin decir cuánto mide.
      register(web, { "transfer-encoding": "chunked" }, big),
      register(web, {}, "{"),
      register(web, {}, JSON.stringify({ ...PROFILE, status: "ACTIVE" })),
      register(web, { origin: "https://evil.com" }),
      register(web, { authorization: "" }),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([
      415, 415, 415, 413, 413, 400, 400, 403, 401,
    ]);
    for (const answer of answers) {
      expect(noStore(answer)).toContain("no-store");
      expect(answer.body).not.toContain("canary");
    }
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
      // Se puede escribir, pero no leer.
      send(web.url, "/api/auth/me"),
      send(web.url, "/api/auth/config"),
      post(orphan, "/api/auth/session"),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([
      200, 200, 200, 200, 307, 201, 403, 401, 204, 405, 405, 405, 404, 502,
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

  // Tres peticiones: la página, abrir la sesión y leer el idioma de quien entra.
  it("con 0 saltos no se envía ninguna, ni el secreto", async () => {
    await send(web.url, "/profile", { headers: as("ana", forwarded) });
    await post(web, "/api/auth/session", forwarded);

    expect(backend.received).toHaveLength(3);
    for (const { headers } of backend.received) {
      expect(headers["x-client-ip"]).toBeUndefined();
      expect(headers["x-proxy-secret"]).toBeUndefined();
      expect(headers["x-forwarded-for"]).toBeUndefined();
    }
  });

  it("con 1 salto, la que añadió el proxy; la inventada se ignora", async () => {
    await send(proxied.url, "/profile", { headers: as("ana", forwarded) });
    await post(proxied, "/api/auth/session", forwarded);

    expect(backend.received).toHaveLength(3);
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
      await register(server);
      await register(server, {}, `{"firstName": "${BODY}"`);
    }
    await send(orphan.url, "/profile", { headers: { cookie: "__session=cookie-canary" } });
    await expect.poll(() => orphan.output()).toContain('"path":"/auth/me"');

    expect(orphan.output()).toContain(
      '"path":"/auth/session","reason":"network","code":"ECONNREFUSED"',
    );
    for (const server of [web, proxied, orphan]) {
      for (const canary of [
        ID_TOKEN,
        "Bearer",
        "cookie-canary",
        "__session",
        BODY,
        SECRET,
        PROFILE.firstName,
      ]) {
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
      await register(dev);
      await send(dev.url, "/profile", { headers: { cookie: "__session=cookie-canary" } });
      await send(dev.url, `/users?q=${SEARCH}`, { headers: { cookie: "__session=cookie-canary" } });
      // Cada petición se apunta al terminar: cuando sale esta, las anteriores ya habrían salido.
      await send(dev.url, "/forgot-password");
      await expect.poll(() => dev.output()).toContain("GET /forgot-password");
      for (const canary of [
        SEARCH,
        ID_TOKEN,
        "Bearer",
        "cookie-canary",
        BODY,
        SECRET,
        PROFILE.firstName,
      ]) {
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

  const policyOf = (answer: Answer) => String(answer.headers["content-security-policy"]);
  const nonceOf = (answer: Answer) => /'nonce-([\w+/]{22}==)'/.exec(policyOf(answer))?.[1];

  it("ninguna respuesta pierde sus cabeceras de seguridad", async () => {
    const page = await send(web.url, "/login");
    const script = /src="(\/_next\/static\/[^"]+\.js[^"]*)"/.exec(page.body)?.[1] as string;
    const pages: [string, Answer, number][] = [
      ["entrada", page, 200],
      ["registro", await send(web.url, "/register"), 200],
      ["recuperación", await send(web.url, "/forgot-password"), 200],
      ...(await Promise.all(
        ["/", "/profile", "/users", "/roles", "/settings"].map(
          async (path): Promise<[string, Answer, number]> => [
            path,
            await send(web.url, path, { headers: as("ajustadora") }),
            200,
          ],
        ),
      )),
      ["no existe", await send(web.url, "/no-existe", { headers: as("ana") }), 404],
      ["la API falla", await send(web.url, "/", { headers: as("falla-500") }), 500],
    ];
    const others: [string, Answer, number][] = [
      ["sin sesión", await send(web.url, "/users"), 307],
      ["api", await send(web.url, "/api/no-existe"), 404],
      ["script", await send(web.url, script), 200],
    ];
    for (const [name, answer, status] of [...pages, ...others]) {
      expect(answer.status, name).toBe(status);
      expect(answer.headers, name).toMatchObject({
        "content-security-policy": expect.stringMatching(/(^|; )frame-ancestors 'none'(;|$)/),
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin",
      });
      expect(answer.headers["x-powered-by"], name).toBeUndefined();
    }
    for (const [name, answer] of pages) {
      const policy = policyOf(answer);
      for (const directive of [
        "default-src 'none'",
        "script-src 'nonce-",
        "connect-src 'self' https://identitytoolkit.googleapis.com;",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ]) {
        expect(policy, name).toContain(directive);
      }
      expect(policy, name).not.toMatch(/unsafe-inline|unsafe-eval/);
    }
  });

  it("cada página lleva un nonce nuevo en todos sus scripts, y nada en línea sin él", async () => {
    const paths = ["/login", "/", "/profile", "/users", "/roles", "/settings"];
    const pages = await Promise.all(
      [...paths, ...paths].map((path) => send(web.url, path, { headers: as("todo") })),
    );
    expect(new Set(pages.map(nonceOf)).size).toBe(pages.length);
    for (const page of pages) {
      const scripts = page.body.match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length).toBeGreaterThan(5);
      for (const script of scripts) expect(script).toContain(`nonce="${nonceOf(page)}"`);
      expect(page.body).not.toMatch(/<style|<[^>]+ on\w+="/);
    }
  });

  it("cada atributo `style` del HTML tiene su hash, y no sobra ninguno (si falla, revisa STYLE_ATTRIBUTES en csp.ts)", async () => {
    const pages = await Promise.all([
      ...["/login", "/register", "/forgot-password"].map((path) => send(web.url, path)),
      ...["/", "/profile", "/users", "/roles", "/settings", "/no-existe"].map((path) =>
        send(web.url, path, { headers: as("todo") }),
      ),
      send(web.url, "/", { headers: as("falla-500") }),
    ]);
    const styles = new Set(
      pages.flatMap(({ body }) =>
        [...body.matchAll(/<[^>]+ style="([^"]*)"/g)].map(([, style]) => style ?? ""),
      ),
    );
    const hashed = [...styles].map((style) => ({
      style,
      hash: `'sha256-${createHash("sha256").update(style).digest("base64")}'`,
    }));
    const allowed =
      /style-src-attr 'unsafe-hashes' ([^;]+)/
        .exec(policyOf(pages[0] as Answer))?.[1]
        ?.split(" ") ?? [];
    expect(hashed.filter(({ hash }) => !allowed.includes(hash))).toEqual([]);
    expect(allowed.filter((hash) => !hashed.some((one) => one.hash === hash))).toEqual([]);
  });

  it("quien llama no elige el nonce ni la política", async () => {
    const page = await send(web.url, "/login", {
      headers: {
        "x-nonce": "elegido-canary",
        "content-security-policy": "script-src 'nonce-elegido-canary'",
      },
    });
    expect(nonceOf(page)).toBeDefined();
    expect(policyOf(page) + page.body).not.toContain("canary");
  });
});
