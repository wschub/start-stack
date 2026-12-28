import { beforeEach, describe, expect, it, vi } from "vitest";
import { API_ROUTES } from "@/server/api-routes";

const APP = "https://app.example.com";
const SECRET = "secreto-compartido-0123456789-abcdefghijklmnop";
const ID_TOKEN = "eyJ-id-token.canary.firma";
const COOKIE = "eyJ-cookie.canary.firma";
const BODY = "cuerpo-canary";

/** Lo que recibió la API. */
let sent: { url: string; method: string; headers: Headers; body: unknown }[] = [];
let answer: () => Response | Promise<Response>;

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv("API_URL", "http://api.internal:3000");
  vi.stubEnv("APP_ORIGIN", APP);
  vi.stubEnv("CLIENT_IP_HOPS", "0");
  vi.stubEnv("PROXY_SECRET", SECRET);
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return (await import("@/server/forward")).handleApi;
}

beforeEach(() => {
  sent = [];
  answer = () => Response.json({ expiresAt: "2030-01-01T00:00:00.000Z" }, { status: 201 });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({
      url,
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: init.body,
    });
    return answer();
  });
});

const SESSION = "/api/auth/session";
const LOGOUT = "/api/auth/logout";
const REGISTER = "/api/auth/register";
const PROFILE = { firstName: "Ana", lastName: "Prueba", locale: "es" };
const good = { origin: APP, "x-csrf-protection": "1" };

const post = (path: string, headers: Record<string, string> = {}, method = "POST") =>
  new Request(`https://da-igual.example${path}`, {
    method,
    headers: {
      ...good,
      authorization: `Bearer ${ID_TOKEN}`,
      cookie: `__session=${COOKIE}`,
      ...headers,
    },
    ...(method === "GET" || method === "HEAD" ? {} : { body: BODY }),
  });

describe("lista cerrada de /api", () => {
  it("son exactamente estas rutas: una nueva debe pasar por aquí", () => {
    expect(API_ROUTES.map(({ method, public: path, target }) => [method, path, target])).toEqual([
      ["POST", SESSION, "/auth/session"],
      ["POST", LOGOUT, "/auth/logout"],
      ["POST", REGISTER, "/auth/register"],
    ]);
    expect(API_ROUTES.map(({ credential, body }) => [credential, body?.maxBytes])).toEqual([
      ["bearer", undefined],
      ["session", undefined],
      ["bearer", 4096],
    ]);
  });

  it.each([
    "/api",
    "/api/",
    "/api/auth/me",
    "/api/users",
    "/api/auth/logout-all",
    "/api/auth/session/",
    "/api/auth/session/x",
    "/api/auth/session?a=1",
    "/api/auth/register?firstName=Ana",
    "/api/auth/register/",
    "/api/auth/password/forgot",
    "/api//auth/session",
    "/api/auth%2Fsession",
    "/api/AUTH/session",
    "/api/auth/session%00",
    "/api/http://evil.com",
    "/api/auth/%2e%2e%2fusers",
  ])("404 y ninguna llamada a la API: %s", async (path) => {
    const response = await (await load())(post(path));

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(sent).toEqual([]);
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"])("405 con %s", async (method) => {
    const handle = await load();
    for (const { public: path } of API_ROUTES) {
      const response = await handle(post(path, {}, method));

      expect(response.status, path).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(sent).toEqual([]);
  });
});

describe("CSRF", () => {
  it.each([
    ["otro sitio", { origin: "https://evil.com" }],
    ["un subdominio", { origin: "https://x.app.example.com" }],
    ["otro esquema", { origin: "http://app.example.com" }],
    ["un prefijo", { origin: `${APP}.evil.com` }],
    ["null", { origin: "null" }],
    ["vacío", { origin: "" }],
    // Quien falsifica las dos cabeceras a la vez no gana nada: Host no se mira.
    [
      "igual que Host",
      { origin: "https://evil.com", host: "evil.com", "x-forwarded-host": "evil.com" },
    ],
  ])("403 si el origen es %s", async (_name, headers) => {
    const handle = await load();
    for (const path of [SESSION, LOGOUT, REGISTER]) {
      const response = await handle(post(path, headers));
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "ORIGIN_NOT_ALLOWED" });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(sent).toEqual([]);
  });

  it("403 sin Origin o sin la cabecera propia", async () => {
    const handle = await load();
    const noOrigin = post(SESSION);
    noOrigin.headers.delete("origin");
    const noHeader = post(SESSION);
    noHeader.headers.delete("x-csrf-protection");

    expect(await (await handle(noOrigin)).json()).toMatchObject({ code: "ORIGIN_NOT_ALLOWED" });
    expect(await (await handle(noHeader)).json()).toMatchObject({ code: "CSRF_HEADER_MISSING" });
    expect(sent).toEqual([]);
  });
});

describe("lo que llega a la API", () => {
  const spoofed = {
    host: "evil.com",
    "x-forwarded-for": "6.6.6.6",
    "x-forwarded-host": "evil.com",
    "x-forwarded-proto": "http",
    "x-real-ip": "6.6.6.6",
    forwarded: "for=6.6.6.6",
    "x-client-ip": "6.6.6.6",
    "x-proxy-secret": "inventado",
    "x-otra": "1",
    "content-type": "text/evil",
    cookie: `otra=1; __session=${COOKIE}; language=es`,
  };

  it("la sesión se abre solo con el ID token: cabeceras hechas desde cero, sin cookie ni cuerpo", async () => {
    await (
      await load()
    )(post(SESSION, spoofed));

    expect(sent).toHaveLength(1);
    const [{ url, method, headers, body }] = sent as [(typeof sent)[0]];
    expect([method, url]).toEqual(["POST", "http://api.internal:3000/auth/session"]);
    expect(body).toBeUndefined();
    const { "x-request-id": requestId, ...rest } = Object.fromEntries(headers);
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(rest).toEqual({
      accept: "application/json",
      "accept-language": "es",
      authorization: `Bearer ${ID_TOKEN}`,
      origin: APP,
      "x-csrf-protection": "1",
    });
  });

  it("el cierre lleva solo la cookie de sesión, sin Authorization", async () => {
    answer = () => new Response(null, { status: 204 });
    await (
      await load()
    )(post(LOGOUT, spoofed));

    expect(sent[0]?.headers.get("cookie")).toBe(`__session=${COOKIE}`);
    expect(sent[0]?.headers.has("authorization")).toBe(false);
  });

  it("la IP va con el secreto, y solo si hay saltos configurados", async () => {
    await (
      await load({ CLIENT_IP_HOPS: "1" })
    )(post(SESSION, { ...spoofed, "x-forwarded-for": "6.6.6.6, 203.0.113.5" }));
    expect(sent[0]?.headers.get("x-client-ip")).toBe("203.0.113.5");
    expect(sent[0]?.headers.get("x-proxy-secret")).toBe(SECRET);

    // Sin una IP válida, tampoco se envía el secreto.
    await (
      await load({ CLIENT_IP_HOPS: "3" })
    )(post(SESSION, spoofed));
    expect(sent[1]?.headers.has("x-client-ip")).toBe(false);
    expect(sent[1]?.headers.has("x-proxy-secret")).toBe(false);
  });

  it.each(["", "Basic abc", "Bearer", "Bearer a b", "Bearer ñ", "Bearer a,b"])(
    "401 sin molestar a la API si el token es %j",
    async (authorization) => {
      const response = await (
        await load()
      )(post(SESSION, { authorization: encodeURI(authorization).replaceAll("%20", " ") }));
      expect(response.status).toBe(401);
      expect(sent).toEqual([]);
    },
  );
});

describe("cuerpos", () => {
  const register = (
    body: BodyInit | null | undefined,
    headers: Record<string, string> = { "content-type": "application/json" },
  ) =>
    new Request(`https://da-igual.example${REGISTER}`, {
      method: "POST",
      headers: {
        ...good,
        authorization: `Bearer ${ID_TOKEN}`,
        cookie: `__session=${COOKIE}`,
        ...headers,
      },
      body,
      duplex: "half",
    } as RequestInit);
  const problemOf = async (response: Response) => {
    expect(response.headers.get("cache-control")).toBe("no-store");
    return { status: response.status, ...((await response.json()) as { code: string }) };
  };

  it.each([
    "application/json",
    "application/json; charset=utf-8",
    "Application/JSON;charset=UTF-8",
  ])("el registro llega validado, con el Bearer y sin la cookie (%s)", async (type) => {
    const spaced = JSON.stringify(PROFILE, null, 4);
    const response = await (await load())(register(spaced, { "content-type": type }));

    expect(response.status).toBe(201);
    expect(sent).toHaveLength(1);
    const [{ url, headers, body }] = sent as [(typeof sent)[0]];
    expect(url).toBe("http://api.internal:3000/auth/register");
    // Vuelto a escribir: no son los bytes recibidos.
    expect(body).toBe(JSON.stringify(PROFILE));
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("authorization")).toBe(`Bearer ${ID_TOKEN}`);
    expect(headers.has("cookie")).toBe(false);
  });

  it.each([
    ["sin tipo", {}],
    ["formulario", { "content-type": "application/x-www-form-urlencoded" }],
    ["texto", { "content-type": "text/plain" }],
    ["multipart", { "content-type": "multipart/form-data; boundary=x" }],
    ["otro juego de caracteres", { "content-type": "application/json; charset=latin1" }],
    ["un tipo parecido", { "content-type": "application/json-patch+json" }],
    ["dos tipos", { "content-type": "application/json, text/plain" }],
    ["comprimido", { "content-type": "application/json", "content-encoding": "gzip" }],
  ])("415 y ninguna llamada a la API: %s", async (_name, headers) => {
    const bytes = new TextEncoder().encode(JSON.stringify(PROFILE));
    const response = await (await load())(register(bytes, headers));

    expect(await problemOf(response)).toMatchObject({
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
    expect(sent).toEqual([]);
  });

  /** Un cuerpo por trozos, sin `Content-Length`. Cuenta cuánto se llegó a pedir. */
  function endless(chunk: string) {
    const state = { pulled: 0, cancelled: false };
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulled += 1;
          controller.enqueue(new TextEncoder().encode(chunk));
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { state, stream };
  }

  it("413 si se pasa del tamaño: lo cuenta al leer, y deja de leer", async () => {
    const handle = await load();
    const { state, stream } = endless("x".repeat(1024));
    expect(await problemOf(await handle(register(stream)))).toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
    expect(state).toEqual({ pulled: 5, cancelled: true });

    // Mentir en `Content-Length` no sirve; si ya dice que se pasa, no se lee nada.
    const lying = endless("x".repeat(1024));
    const json = { "content-type": "application/json" };
    const small = await handle(register(lying.stream, { ...json, "content-length": "10" }));
    expect(small.status).toBe(413);
    const honest = endless("x");
    const big = await handle(register(honest.stream, { ...json, "content-length": "4097" }));
    expect(big.status).toBe(413);
    expect(honest.state.pulled).toBe(0);
    expect(sent).toEqual([]);
  });

  it("el límite es exacto, en bytes y no en letras", async () => {
    const handle = await load();
    const padded = (size: number, text = JSON.stringify(PROFILE)) =>
      text + " ".repeat(size - Buffer.byteLength(text));
    expect((await handle(register(padded(4096)))).status).toBe(201);
    expect((await handle(register(padded(4097)))).status).toBe(413);
    expect((await handle(register("ñ".repeat(2049)))).status).toBe(413);
  });

  it("408 si el cuerpo no acaba de llegar", async () => {
    vi.useFakeTimers();
    try {
      const handle = await load();
      const stuck = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
      const response = handle(register(stuck));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await problemOf(await response)).toMatchObject({ status: 408 });
      expect(sent).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["vacío", null],
    ["a medias", '{"firstName":"Ana"'],
    ["no es JSON", BODY],
    ["UTF-8 roto", new Uint8Array([0x22, 0xff, 0x22])],
  ])("400 si el JSON está %s, sin citarlo", async (_name, body) => {
    const response = await (await load())(register(body));
    const text = await response.clone().text();

    expect(await problemOf(response)).toMatchObject({ status: 400, code: "INVALID_JSON" });
    expect(text).not.toContain("canary");
    expect(sent).toEqual([]);
  });

  it.each([
    ["un campo de más", { ...PROFILE, status: BODY }, "status", "unrecognized_key"],
    ["un correo, que sale del token", { ...PROFILE, email: BODY }, "email", "unrecognized_key"],
    ["un campo que falta", { firstName: "Ana" }, "lastName", "invalid_type"],
    ["otro tipo", { ...PROFILE, firstName: { a: BODY } }, "firstName", "invalid_type"],
    ["un texto largo", { ...PROFILE, lastName: "x".repeat(201) }, "lastName", "too_big"],
    ["una lista", [PROFILE], "body", "invalid_type"],
    ["null", null, "body", "invalid_type"],
  ])("400 con el formato de la API: %s", async (_name, body, field, code) => {
    const response = await (await load())(register(JSON.stringify(body)));
    const text = await response.clone().text();

    expect(await problemOf(response)).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      errors: [{ field, code }],
    });
    expect(text).not.toContain("canary");
    expect(sent).toEqual([]);
  });

  it("`__proto__` y las claves repetidas no pasan", async () => {
    const handle = await load();
    const proto = '{"firstName":"Ana","lastName":"P","__proto__":{"status":"x"}}';
    expect((await handle(register(proto))).status).toBe(400);
    expect(sent).toEqual([]);
    await handle(register('{"firstName":"Uno","firstName":"Dos","lastName":"P"}'));
    expect(sent[0]?.body).toBe('{"firstName":"Dos","lastName":"P"}');
  });

  it("sin credencial ni origen válidos, el cuerpo ni se lee", async () => {
    const handle = await load();
    const json = { "content-type": "application/json" };
    for (const [headers, status] of [
      [{ ...json, authorization: "" }, 401],
      [{ ...json, origin: "https://evil.com" }, 403],
    ] as const) {
      const { state, stream } = endless("x");
      expect((await handle(register(stream, headers))).status).toBe(status);
      expect(state.pulled).toBe(0);
    }
    expect(sent).toEqual([]);
  });
});

describe("lo que vuelve al navegador", () => {
  it("el estado, el JSON y la cookie de sesión; nada más", async () => {
    answer = () => {
      const response = Response.json({ expiresAt: "x" }, { status: 201 });
      response.headers.append("set-cookie", `__session=${COOKIE}; Path=/; HttpOnly`);
      response.headers.append("set-cookie", "interna=1");
      response.headers.set("server", "interno");
      response.headers.set("cache-control", "public, max-age=60");
      response.headers.set("retry-after", "30");
      return response;
    };
    const response = await (await load())(post(SESSION));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ expiresAt: "x" });
    expect(response.headers.getSetCookie()).toEqual([`__session=${COOKIE}; Path=/; HttpOnly`]);
    expect([...response.headers.keys()].sort()).toEqual([
      "cache-control",
      "content-type",
      "retry-after",
      "set-cookie",
    ]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("un error de la API llega con su código; una página de error, no", async () => {
    const handle = await load();
    answer = () => Response.json({ code: "ACCOUNT_INACTIVE" }, { status: 403 });
    expect(await (await handle(post(SESSION))).json()).toEqual({ code: "ACCOUNT_INACTIVE" });

    answer = () => new Response("<h1>nginx interno</h1>", { status: 502 });
    const html = await handle(post(SESSION));
    expect(html.status).toBe(502);
    expect(await html.text()).not.toContain("nginx");
  });

  it("una redirección de la API no se sigue ni se enseña", async () => {
    answer = () => new Response(null, { status: 302, headers: { location: "http://interno/" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await (await load())(post(SESSION));

    expect(response.status).toBe(502);
    expect(response.headers.has("location")).toBe(false);
  });

  it("el cierre borra la cookie aunque la API falle, o no haya ninguna válida", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = await load();
    const failures: (() => Response)[] = [
      () => Response.json({}, { status: 500 }),
      () => {
        throw new TypeError("fetch failed");
      },
    ];
    for (const failure of failures) {
      answer = failure;
      const response = await handle(post(LOGOUT));
      expect(response.status).toBe(204);
      expect(response.headers.getSetCookie()).toEqual([
        "__session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax",
      ]);
    }
    expect((await handle(post(LOGOUT, { cookie: "__session=con espacios" }))).status).toBe(204);
  });
});

describe("nada sensible en el log", () => {
  const failing: [string, number, () => Response][] = [
    [
      "red",
      502,
      () => {
        // El peor caso: un error que lleva dentro la petición entera.
        const cause = Object.assign(new Error(`${ID_TOKEN} ${COOKIE} ${SECRET}`), {
          code: "ECONNREFUSED",
          headers: { authorization: ID_TOKEN },
        });
        throw new TypeError(`fetch failed ${ID_TOKEN}`, { cause });
      },
    ],
    [
      "código que no lo es",
      502,
      () => {
        throw new TypeError("x", { cause: { code: `Bearer ${ID_TOKEN}` } });
      },
    ],
    [
      "tiempo agotado",
      504,
      () => {
        throw new DOMException(ID_TOKEN, "TimeoutError");
      },
    ],
    [
      "un 500",
      500,
      () => Response.json({ code: "INTERNAL_ERROR", detail: ID_TOKEN }, { status: 500 }),
    ],
  ];

  it.each(failing)("ni con un fallo de %s", async (_name, status, failure) => {
    const lines: unknown[][] = [];
    for (const level of ["error", "warn", "log", "info", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args));
    }
    answer = failure;
    const handle = await load({ CLIENT_IP_HOPS: "1" });
    const response = await handle(post(SESSION, { "x-forwarded-for": "203.0.113.5" }));
    await handle(post(LOGOUT, { "x-forwarded-for": "203.0.113.5" }));

    expect(response.status).toBe(status);
    expect(lines).toHaveLength(2);
    const log = lines.flat().join("\n");
    expect(log).toContain('"path":"/auth/session"');
    for (const canary of [ID_TOKEN, COOKIE, SECRET, BODY, "Bearer", "203.0.113.5"]) {
      expect(log).not.toContain(canary);
    }
  });
});
