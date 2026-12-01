/**
 * Un backend simulado en memoria con MSW, derivado de los contratos reales:
 *  - sesión: POST /auth/login, /auth/refresh, /auth/logout y GET /auth/me (hex-mockup/src/modules/auth)
 *  - listados: GET /users y /roles con page, pageSize, sort, q y filter[...] (docs/list-contract.md)
 *  - errores: application/problem+json con { status, code, detail, errors? }
 */
import { http, HttpResponse, type HttpHandler } from "msw";
import type { MeResponse, Role, UserListItem } from "@/lib/api/types";

export const API = "http://api.test";

const ALL_PERMISSIONS = [
  "users:read",
  "users:manage",
  "users:update",
  "roles:read",
  "roles:manage",
  "roles:assign",
];

export interface Account {
  email: string;
  password: string;
  me: MeResponse;
}

function makeUser(n: number, status: "ACTIVE" | "INACTIVE", roles: string[]): UserListItem {
  return {
    publicId: `user-${n}`,
    email: `user${n}@example.com`,
    firstName: `Nombre${n}`,
    lastName: `Apellido${n}`,
    countryDefault: null,
    mobilePhone: null,
    locale: "es",
    status,
    createdAt: "2026-01-15T10:00:00.000Z",
    roles,
  };
}

export const ADMIN: Account = {
  email: "admin@example.com",
  password: "admin-password",
  me: {
    user: {
      ...makeUser(0, "ACTIVE", []),
      email: "admin@example.com",
      firstName: "Ada",
      lastName: "Admin",
    },
    roles: ["SUPER_ADMIN"],
    permissions: ALL_PERMISSIONS,
  },
};

/** Puede leer usuarios pero no roles: sirve para probar guards y KPIs ocultos. */
export const SUPPORT: Account = {
  email: "soporte@example.com",
  password: "soporte-password",
  me: {
    user: {
      ...makeUser(99, "ACTIVE", []),
      email: "soporte@example.com",
      firstName: "Sol",
      lastName: "Soporte",
    },
    roles: ["Soporte"],
    permissions: ["users:read"],
  },
};

/** Con sesión pero sin ningún permiso. */
export const NOBODY: Account = {
  email: "nadie@example.com",
  password: "nadie-password",
  me: {
    user: {
      ...makeUser(98, "ACTIVE", []),
      email: "nadie@example.com",
      firstName: "Nico",
      lastName: "Nadie",
    },
    roles: [],
    permissions: [],
  },
};

export const USERS: UserListItem[] = [
  makeUser(1, "ACTIVE", ["SUPER_ADMIN"]),
  makeUser(2, "ACTIVE", ["Soporte"]),
  makeUser(3, "ACTIVE", ["Soporte"]),
  makeUser(4, "ACTIVE", []),
  makeUser(5, "ACTIVE", []),
  makeUser(6, "INACTIVE", []),
  makeUser(7, "INACTIVE", ["Soporte"]),
];

export const ROLES: Role[] = ["SUPER_ADMIN", "Soporte", "Ventas"].map((name, i) => ({
  publicId: `role-${i}`,
  name,
  description: null,
  isSystem: i === 0,
  permissions: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
}));

const problem = (status: number, code: string, errors?: { field: string; code: string }[]) =>
  HttpResponse.json(
    {
      type: "about:blank",
      title: "Error",
      status,
      code,
      detail: code,
      ...(errors ? { errors } : {}),
    },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );

/** `GET /users?...` con la paginación, el filtro y el `meta` del contrato. */
function paginate<T extends object>(items: T[], url: URL, filters: Record<string, keyof T>) {
  const param = (name: string) => url.searchParams.get(name);
  const page = Number(param("page") ?? 1);
  const pageSize = Number(param("pageSize") ?? 20);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    return problem(400, "VALIDATION_ERROR", [{ field: "page", code: "invalid_value" }]);
  }
  let rows = items;
  for (const [name, key] of Object.entries(filters)) {
    const wanted = param(`filter[${name}]`);
    if (wanted !== null) rows = rows.filter((row) => String(row[key]) === wanted);
  }
  const q = param("q")?.toLowerCase();
  if (q) rows = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(q));
  const total = rows.length;
  return HttpResponse.json({
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
}

/** El estado del servidor simulado. Una instancia por archivo de pruebas; `reset()` entre pruebas. */
export function createBackend() {
  const accounts = [ADMIN, SUPPORT, NOBODY];
  const state = {
    /** La cookie `refresh_token`: el correo de la cuenta con sesión, o null. */
    cookie: null as string | null,
    tokens: new Map<string, string>(),
    counter: 0,
    refreshCalls: 0,
    requests: [] as { method: string; path: string; search: string }[],
    /** Para probar la renovación: cuántos segundos tarda /auth/refresh. */
    refreshDelayMs: 0,
    /** Hace que /auth/refresh devuelva este estado (p. ej. 500) en vez de renovar. */
    refreshFailure: null as number | null,
  };

  const newToken = (email: string) => {
    const token = `access-${++state.counter}`;
    state.tokens.set(token, email);
    return token;
  };
  const accountOf = (request: Request): Account | null => {
    const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");
    const email = bearer ? state.tokens.get(bearer) : undefined;
    return accounts.find((a) => a.email === email) ?? null;
  };
  const guard = (request: Request, permission?: string) => {
    const account = accountOf(request);
    if (!account) return { error: problem(401, "UNAUTHENTICATED") };
    if (permission && !account.me.permissions.includes(permission)) {
      return { error: problem(403, "FORBIDDEN") };
    }
    return { account };
  };

  const handlers: HttpHandler[] = [
    http.post(`${API}/auth/login`, async ({ request }) => {
      const body = (await request.json()) as { email: string; password: string };
      const account = accounts.find((a) => a.email === body.email && a.password === body.password);
      if (!account) return problem(401, "INVALID_CREDENTIALS");
      state.cookie = account.email;
      return HttpResponse.json({
        accessToken: newToken(account.email),
        tokenType: "Bearer",
        expiresIn: 900,
        user: account.me.user,
      });
    }),

    http.post(`${API}/auth/refresh`, async ({ request }) => {
      state.refreshCalls++;
      state.requests.push({ method: "POST", path: "/auth/refresh", search: "" });
      if (request.headers.get("x-csrf-protection") === null)
        return problem(403, "CSRF_HEADER_MISSING");
      if (state.refreshDelayMs) await new Promise((r) => setTimeout(r, state.refreshDelayMs));
      if (state.refreshFailure) return problem(state.refreshFailure, "INTERNAL_ERROR");
      if (!state.cookie) return problem(401, "INVALID_REFRESH_TOKEN");
      return HttpResponse.json({
        accessToken: newToken(state.cookie),
        tokenType: "Bearer",
        expiresIn: 900,
      });
    }),

    http.post(`${API}/auth/logout`, ({ request }) => {
      if (request.headers.get("x-csrf-protection") === null)
        return problem(403, "CSRF_HEADER_MISSING");
      state.cookie = null;
      return new HttpResponse(null, { status: 204 });
    }),

    http.get(`${API}/auth/me`, ({ request }) => {
      const { account, error } = guard(request);
      return error ?? HttpResponse.json(account!.me);
    }),

    http.get(`${API}/users`, ({ request }) => {
      const url = new URL(request.url);
      state.requests.push({ method: "GET", path: "/users", search: url.search });
      const { error } = guard(request, "users:read");
      return error ?? paginate(USERS, url, { status: "status" });
    }),

    http.get(`${API}/roles`, ({ request }) => {
      const url = new URL(request.url);
      state.requests.push({ method: "GET", path: "/roles", search: url.search });
      const { error } = guard(request, "roles:read");
      return error ?? paginate(ROLES, url, { isSystem: "isSystem" });
    }),
  ];

  return {
    handlers,
    state,
    /** Deja la cookie de refresh como si esa cuenta ya hubiera entrado en una visita anterior. */
    signInCookie(account: Account) {
      state.cookie = account.email;
    },
    /** Invalida los access tokens emitidos (como si hubieran caducado) sin tocar la cookie. */
    expireAccessTokens() {
      state.tokens.clear();
    },
    reset() {
      state.cookie = null;
      state.tokens.clear();
      state.counter = 0;
      state.refreshCalls = 0;
      state.requests = [];
      state.refreshDelayMs = 0;
      state.refreshFailure = null;
    },
  };
}

export const backend = createBackend();
