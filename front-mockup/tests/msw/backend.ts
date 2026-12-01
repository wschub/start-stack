/**
 * Un backend simulado en memoria con MSW, derivado de los contratos reales:
 *  - sesión: POST /auth/login, /auth/refresh, /auth/logout y GET /auth/me (hex-mockup/src/modules/auth)
 *  - listados: GET /users y /roles con page, pageSize, sort, q y filter[...] (docs/list-contract.md)
 *  - errores: application/problem+json con { status, code, detail, errors? }
 */
import { http, HttpResponse, type HttpHandler } from "msw";
import { runList, type ListSpec } from "./list-engine";
import type { AuthConfig, MeResponse, Role, UserListItem } from "@/lib/api/types";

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
    createdAt: `2026-01-${String(10 + (n % 15)).padStart(2, "0")}T10:00:00.000Z`,
    roles,
  };
}

export const ADMIN: Account = {
  email: "admin@example.com",
  password: "admin-password",
  me: {
    // Es la primera fila de USERS: el administrador que usa la aplicación también sale en la tabla.
    user: {
      ...makeUser(1, "ACTIVE", []),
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

const seedUsers = (): UserListItem[] => [
  {
    ...makeUser(1, "ACTIVE", ["SUPER_ADMIN"]),
    email: "admin@example.com",
    firstName: "Ada",
    lastName: "Admin",
  },
  makeUser(2, "ACTIVE", ["Soporte"]),
  makeUser(3, "ACTIVE", ["Soporte"]),
  makeUser(4, "ACTIVE", []),
  makeUser(5, "ACTIVE", []),
  makeUser(6, "INACTIVE", []),
  makeUser(7, "INACTIVE", ["Soporte"]),
];

export const USERS: readonly UserListItem[] = seedUsers();

/** Los usuarios del servidor simulado (mutables) y los ganchos para provocar fallos y latencia. */
export const usersState = {
  items: seedUsers(),
  /** Compuerta de las escrituras: mientras esté cerrada ninguna responde (para ver el estado optimista). */
  gate: null as Promise<void> | null,
  release: null as (() => void) | null,
  /** Cierra la compuerta y devuelve la función que la abre. No depende del reloj: sin carreras. */
  hold(): () => void {
    this.gate = new Promise<void>((resolve) => {
      this.release = resolve;
    });
    return () => this.release?.();
  },
  /** Ids cuyo cambio de estado devolverá 500. */
  failStatusFor: new Set<string>(),
  /** Si es 500, el próximo PATCH /users/:id devuelve 500. */
  failNextUpdate: false,
  requests: [] as { method: string; path: string; body?: unknown }[],
  reset() {
    this.items = seedUsers();
    this.release?.();
    this.gate = null;
    this.release = null;
    this.failStatusFor = new Set();
    this.failNextUpdate = false;
    this.requests = [];
  },
};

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

const usersSpec: ListSpec<UserListItem> = {
  sort: ["createdAt", "updatedAt", "email", "firstName", "lastName", "status"] as never,
  search: ["email", "firstName", "lastName"],
  filters: {
    status: { kind: "enum", field: "status", values: ["ACTIVE", "INACTIVE"] },
    role: { kind: "string", field: "roles", match: (row, value) => row.roles.includes(value) },
    createdAt: { kind: "date-range", field: "createdAt" },
  },
  id: "publicId",
};

const rolesSpec: ListSpec<Role> = {
  sort: ["name", "createdAt", "updatedAt", "isSystem"],
  search: ["name", "description"] as never,
  filters: { isSystem: { kind: "boolean", field: "isSystem" } },
  id: "publicId",
};

/** Por defecto el backend simulado admite todo (jwt con registro público). */
const DEFAULT_CONFIG: AuthConfig = {
  authProvider: "jwt",
  publicRegistration: true,
  passwordReset: true,
  passwordChange: true,
};

/** El perfil original de cada cuenta, para restaurarlo tras editarlo en una prueba. */
const originalMe = new Map<string, MeResponse>(
  [ADMIN, SUPPORT, NOBODY].map((account) => [account.email, account.me]),
);

/** El estado del servidor simulado. Una instancia por archivo de pruebas; `reset()` entre pruebas. */
export function createBackend() {
  const accounts: Account[] = [ADMIN, SUPPORT, NOBODY];
  const accountsOf = () => accounts;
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
    /** Si es true, el registro responde 429. */
    rateLimited: false,
    /** Lo que responde `GET /auth/config`; las pruebas lo cambian para probar las rutas condicionales. */
    config: { ...DEFAULT_CONFIG } as AuthConfig,
    /** Cuentas creadas por `POST /auth/register`. */
    registered: [] as Account[],
    /** Tokens de reset y códigos vigentes: valor → correo. */
    resetTokens: new Map<string, string>(),
    resetCodes: new Map<string, string>(),
    /** Cuántos intentos fallidos lleva cada correo con código (5 y se invalida). */
    codeAttempts: new Map<string, number>(),
    /** Peticiones de recuperación recibidas (para comprobar que la respuesta no enumera). */
    forgotRequests: [] as { email: string; method: string }[],
    /** Contraseña original de cada cuenta, para restaurarla en `reset()`. */
    passwords: new Map<string, string>(accountsOf().map((a) => [a.email, a.password])),
  };
  /** Access tokens que dejaron de valer porque la contraseña cambió (`401 PASSWORD_CHANGED`). */
  const stale = new Set<string>();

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
    const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");
    if (bearer && stale.has(bearer)) return { error: problem(401, "PASSWORD_CHANGED") };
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

    http.get(`${API}/auth/config`, () => HttpResponse.json(state.config)),

    http.post(`${API}/auth/register`, async ({ request }) => {
      if (!state.config.publicRegistration) return problem(404, "NOT_FOUND");
      const body = (await request.json()) as {
        email: string;
        password: string;
        firstName: string;
        lastName: string;
        locale?: string;
      };
      state.requests.push({ method: "POST", path: "/auth/register", search: "" });
      if (state.rateLimited) return problem(429, "TOO_MANY_REQUESTS");
      if (body.password.length < 12 || body.password.length > 128)
        return problem(400, "VALIDATION_ERROR", [{ field: "password", code: "WEAK_PASSWORD" }]);
      if (accounts.some((a) => a.email.toLowerCase() === body.email.toLowerCase()))
        return problem(409, "EMAIL_ALREADY_EXISTS");
      const user: UserListItem = {
        ...makeUser(200 + state.registered.length, "ACTIVE", []),
        email: body.email,
        firstName: body.firstName,
        lastName: body.lastName,
        locale: body.locale ?? "es",
      };
      const account: Account = {
        email: body.email,
        password: body.password,
        me: { user, roles: [], permissions: [] },
      };
      accounts.push(account);
      state.registered.push(account);
      return HttpResponse.json({ user }, { status: 201 });
    }),

    // Siempre 202, exista o no el correo (no se enumeran usuarios).
    http.post(`${API}/auth/password/forgot`, async ({ request }) => {
      const body = (await request.json()) as { email: string; method: "link" | "code" };
      state.forgotRequests.push(body);
      const account = accounts.find((a) => a.email === body.email);
      if (account) {
        if (body.method === "code") {
          state.resetCodes.set(body.email, "123456");
          state.codeAttempts.set(body.email, 0);
        } else state.resetTokens.set("reset-token-1", body.email);
      }
      return new HttpResponse(null, { status: 202 });
    }),

    http.post(`${API}/auth/password/reset`, async ({ request }) => {
      const body = (await request.json()) as {
        token?: string;
        email?: string;
        code?: string;
        password: string;
      };
      let email: string | undefined;
      if (body.token !== undefined) {
        email = state.resetTokens.get(body.token);
        if (!email) return problem(400, "INVALID_RESET_TOKEN");
      } else {
        const wanted = body.email ?? "";
        const attempts = state.codeAttempts.get(wanted) ?? 0;
        if (attempts >= 5 || state.resetCodes.get(wanted) !== body.code) {
          state.codeAttempts.set(wanted, attempts + 1);
          return problem(400, "INVALID_RESET_CODE");
        }
        email = wanted;
      }
      if (body.password.length < 12 || body.password.length > 128)
        return problem(400, "VALIDATION_ERROR", [{ field: "password", code: "WEAK_PASSWORD" }]);
      const account = accounts.find((a) => a.email === email);
      if (account) account.password = body.password;
      state.resetTokens.clear();
      state.resetCodes.clear();
      state.cookie = null; // el reset revoca todas las sesiones
      state.tokens.clear();
      return new HttpResponse(null, { status: 204 });
    }),

    http.patch(`${API}/auth/me`, async ({ request }) => {
      const { account, error } = guard(request);
      if (error) return error;
      const body = (await request.json()) as {
        firstName?: string;
        lastName?: string;
        locale?: string;
      };
      state.requests.push({ method: "PATCH", path: "/auth/me", search: JSON.stringify(body) });
      if (body.locale && !["es", "en"].includes(body.locale))
        return problem(400, "VALIDATION_ERROR", [{ field: "locale", code: "INVALID_LOCALE" }]);
      account!.me = { ...account!.me, user: { ...account!.me.user, ...body } };
      return HttpResponse.json({ user: account!.me.user });
    }),

    http.post(`${API}/auth/password/change`, async ({ request }) => {
      const { account, error } = guard(request);
      if (error) return error;
      const body = (await request.json()) as { currentPassword: string; newPassword: string };
      state.requests.push({ method: "POST", path: "/auth/password/change", search: "" });
      if (body.currentPassword !== account!.password)
        return problem(400, "VALIDATION_ERROR", [
          { field: "currentPassword", code: "INVALID_CURRENT_PASSWORD" },
        ]);
      if (body.newPassword === body.currentPassword)
        return problem(400, "VALIDATION_ERROR", [{ field: "newPassword", code: "SAME_PASSWORD" }]);
      if (body.newPassword.length < 12 || body.newPassword.length > 128)
        return problem(400, "VALIDATION_ERROR", [{ field: "newPassword", code: "WEAK_PASSWORD" }]);
      account!.password = body.newPassword;
      // Los access tokens anteriores dejan de valer; el de esta sesión nueva sí.
      for (const [token, email] of state.tokens) if (email === account!.email) stale.add(token);
      return HttpResponse.json({
        accessToken: newToken(account!.email),
        tokenType: "Bearer",
        expiresIn: 900,
      });
    }),

    http.get(`${API}/users`, ({ request }) => {
      const url = new URL(request.url);
      state.requests.push({ method: "GET", path: "/users", search: url.search });
      const { error } = guard(request, "users:read");
      return error ?? runList(usersState.items, url, usersSpec);
    }),

    http.get(`${API}/users/:id`, ({ request, params }) => {
      const { error } = guard(request, "users:read");
      if (error) return error;
      const user = usersState.items.find((item) => item.publicId === params.id);
      return user ? HttpResponse.json({ user }) : problem(404, "USER_NOT_FOUND");
    }),

    http.post(`${API}/users`, async ({ request }) => {
      const { error } = guard(request, "users:manage");
      if (error) return error;
      const body = (await request.json()) as {
        email: string;
        password: string;
        firstName: string;
        lastName: string;
        roleIds?: string[];
      };
      usersState.requests.push({ method: "POST", path: "/users", body });
      await usersState.gate;
      const invalid: { field: string; code: string }[] = [];
      if (!/^\S+@\S+\.\S+$/.test(body.email))
        invalid.push({ field: "email", code: "INVALID_EMAIL" });
      if (body.password.length < 12 || body.password.length > 128)
        invalid.push({ field: "password", code: "WEAK_PASSWORD" });
      const unknown = (body.roleIds ?? []).filter(
        (id) => !ROLES.some((role) => role.publicId === id),
      );
      if (unknown.length > 0) invalid.push({ field: "roleIds", code: "UNKNOWN_ROLE" });
      if (invalid.length > 0) return problem(400, "VALIDATION_ERROR", invalid);
      if (usersState.items.some((u) => u.email.toLowerCase() === body.email.toLowerCase())) {
        return problem(409, "EMAIL_ALREADY_EXISTS");
      }
      const user: UserListItem = {
        ...makeUser(
          100 + usersState.items.length,
          "ACTIVE",
          (body.roleIds ?? []).map((id) => ROLES.find((r) => r.publicId === id)?.name ?? ""),
        ),
        email: body.email,
        firstName: body.firstName,
        lastName: body.lastName,
        createdAt: new Date().toISOString(),
      };
      usersState.items.push(user);
      return HttpResponse.json({ user }, { status: 201 });
    }),

    http.patch(`${API}/users/:id`, async ({ request, params }) => {
      const { error } = guard(request, "users:update");
      if (error) return error;
      const body = (await request.json()) as { firstName?: string; lastName?: string };
      usersState.requests.push({ method: "PATCH", path: `/users/${String(params.id)}`, body });
      await usersState.gate;
      if (usersState.failNextUpdate) {
        usersState.failNextUpdate = false;
        return problem(500, "INTERNAL_ERROR");
      }
      const user = usersState.items.find((item) => item.publicId === params.id);
      if (!user) return problem(404, "USER_NOT_FOUND");
      Object.assign(user, body);
      return HttpResponse.json({ user });
    }),

    http.patch(`${API}/users/:id/status`, async ({ request, params }) => {
      const { account, error } = guard(request, "users:update");
      if (error) return error;
      const { status } = (await request.json()) as { status: "ACTIVE" | "INACTIVE" };
      usersState.requests.push({
        method: "PATCH",
        path: `/users/${String(params.id)}/status`,
        body: { status },
      });
      await usersState.gate;
      const user = usersState.items.find((item) => item.publicId === params.id);
      if (!user) return problem(404, "USER_NOT_FOUND");
      if (usersState.failStatusFor.has(user.publicId)) return problem(500, "INTERNAL_ERROR");
      // Las mismas reglas del backend: no desactivarse y no dejar sin superadministrador activo.
      if (status === "INACTIVE" && user.publicId === account?.me.user.publicId)
        return problem(409, "CANNOT_DEACTIVATE_SELF");
      const activeAdmins = usersState.items.filter(
        (u) => u.status === "ACTIVE" && u.roles.includes("SUPER_ADMIN"),
      );
      if (status === "INACTIVE" && user.roles.includes("SUPER_ADMIN") && activeAdmins.length <= 1)
        return problem(409, "LAST_SUPER_ADMIN");
      user.status = status;
      return HttpResponse.json({ user });
    }),

    http.get(`${API}/roles`, ({ request }) => {
      const url = new URL(request.url);
      state.requests.push({ method: "GET", path: "/roles", search: url.search });
      const { error } = guard(request, "roles:read");
      return error ?? runList(ROLES, url, rolesSpec);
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
      usersState.reset();
      state.refreshDelayMs = 0;
      state.refreshFailure = null;
      state.rateLimited = false;
      state.config = { ...DEFAULT_CONFIG };
      for (const account of state.registered) accounts.splice(accounts.indexOf(account), 1);
      state.registered = [];
      for (const account of accounts) {
        account.password = state.passwords.get(account.email) ?? account.password;
        account.me = originalMe.get(account.email) ?? account.me;
      }
      state.resetTokens.clear();
      state.resetCodes.clear();
      state.codeAttempts.clear();
      state.forgotRequests = [];
      stale.clear();
    },
  };
}

export const backend = createBackend();
