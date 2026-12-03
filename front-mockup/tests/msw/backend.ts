/**
 * Un backend simulado en memoria con MSW, derivado de los contratos reales:
 *  - sesión: POST /auth/login, /auth/refresh, /auth/logout y GET /auth/me (hex-mockup/src/modules/auth)
 *  - listados: GET /users y /roles con page, pageSize, sort, q y filter[...] (docs/list-contract.md)
 *  - errores: application/problem+json con { status, code, detail, errors? }
 */
import { http, HttpResponse, type HttpHandler } from "msw";
import { runList, type ListSpec } from "./list-engine";
import type { AuthConfig, MeResponse, PermissionGroup, Role, UserListItem } from "@/lib/api/types";

export const API = "http://api.test";

const ALL_PERMISSIONS = [
  "users:read",
  "users:manage",
  "users:update",
  "roles:read",
  "roles:manage",
  "roles:assign",
  "settings:read",
  "settings:manage",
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

/** Gestiona roles y asigna (Soporte): es la fila `user2` de la tabla, así puede editarse a sí misma. */
export const MANAGER: Account = {
  email: "user2@example.com",
  password: "manager-password",
  me: {
    user: makeUser(2, "ACTIVE", ["Soporte"]),
    roles: ["Soporte"],
    permissions: ["users:read", "users:update", "roles:read", "roles:assign", "roles:manage"],
  },
};

/** Puede ver los ajustes pero no cambiarlos (ni leer roles). */
export const SETTINGS_READER: Account = {
  email: "lector-ajustes@example.com",
  password: "lector-password",
  me: {
    user: {
      ...makeUser(97, "ACTIVE", []),
      email: "lector-ajustes@example.com",
      firstName: "Lia",
      lastName: "Lectora",
    },
    roles: ["Lector"],
    permissions: ["settings:read"],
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

/** Qué permisos trae cada rol de la semilla. SUPER_ADMIN los tiene todos (los resuelve el servidor). */
const SEED_PERMISSIONS: Record<string, string[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  Soporte: ["users:read", "users:update", "roles:read", "roles:assign", "roles:manage"],
  Ventas: ["users:read"],
};

const seedRoles = (): Role[] =>
  ["SUPER_ADMIN", "Soporte", "Ventas"].map((name, i) => ({
    publicId: `role-${i}`,
    name,
    description: i === 1 ? "Atiende a los clientes" : null,
    isSystem: i === 0,
    permissions: [...(SEED_PERMISSIONS[name] ?? [])],
    userCount: 0,
    createdAt: `2026-01-0${i + 1}T00:00:00.000Z`,
    updatedAt: `2026-01-0${i + 1}T00:00:00.000Z`,
  }));

export const ROLES: Role[] = seedRoles();

/** El catálogo de permisos que sirve `GET /permissions`, con la etiqueta en cada idioma. */
const PERMISSION_LABELS: Record<string, { es: string; en: string }> = {
  "users:read": { es: "Ver usuarios", en: "View users" },
  "users:manage": { es: "Crear usuarios", en: "Create users" },
  "users:update": { es: "Editar usuarios", en: "Edit users" },
  "roles:read": { es: "Ver roles", en: "View roles" },
  "roles:manage": { es: "Gestionar roles", en: "Manage roles" },
  "roles:assign": { es: "Asignar roles", en: "Assign roles" },
  "settings:read": { es: "Ver los ajustes", en: "View settings" },
  "settings:manage": { es: "Cambiar los ajustes", en: "Change settings" },
};

/** Como el backend real: los permisos de roles viven en el módulo `auth` y salen antes que los de `users`. */
const MODULE_PREFIX: Record<string, string> = {
  auth: "roles:",
  users: "users:",
  settings: "settings:",
};

const permissionGroups = (language: "es" | "en"): PermissionGroup[] =>
  ["auth", "users", "settings"].map((module) => ({
    module,
    permissions: ALL_PERMISSIONS.filter((key) => key.startsWith(MODULE_PREFIX[module] ?? "")).map(
      (key) => ({
        key,
        label: PERMISSION_LABELS[key]?.[language] ?? key,
      }),
    ),
  }));

interface StoredSetting {
  value: unknown;
  updatedAt: string;
  updatedBy: { publicId: string; email: string } | null;
}

/** El catálogo de ajustes del servidor simulado, con textos en cada idioma (como el backend real). */
const SETTING_DEFS = [
  {
    key: "public_registration",
    type: "boolean" as const,
    group: "registration",
    default: false,
    envVar: "PUBLIC_REGISTRATION",
    label: { es: "Registro público", en: "Public registration" },
    description: {
      es: "Cualquier persona puede crear su cuenta.",
      en: "Anyone can create their own account.",
    },
  },
  {
    key: "default_registration_role",
    type: "role" as const,
    group: "registration",
    default: null as string | null,
    label: { es: "Rol por defecto al registrarse", en: "Default role on sign-up" },
    description: {
      es: "Rol de las cuentas que se registran solas (solo lectura).",
      en: "Role of self-registered accounts (read-only).",
    },
  },
];

/** Ajustes de otros tipos, solo para probar los controles (`settingsState.demo = true` los muestra). */
const DEMO_DEFS = [
  {
    key: "support_email",
    type: "string" as const,
    group: "demo",
    default: "ayuda@example.com" as string | null,
    label: { es: "Correo de soporte", en: "Support email" },
    description: { es: "Dónde escriben los usuarios.", en: "Where users write." },
  },
  {
    key: "page_size",
    type: "number" as const,
    group: "demo",
    default: 20 as number | null,
    label: { es: "Tamaño de página", en: "Page size" },
    description: { es: "Filas por página (1 a 100).", en: "Rows per page (1 to 100)." },
  },
  {
    key: "color_mode",
    type: "enum" as const,
    group: "demo",
    default: "claro" as string | null,
    options: ["claro", "oscuro"],
    label: { es: "Modo de color", en: "Color mode" },
    description: { es: "Aspecto de la aplicación.", en: "Look of the app." },
  },
];

interface SettingDef {
  key: string;
  type: "boolean" | "string" | "number" | "enum" | "role";
  group: string;
  default: unknown;
  envVar?: string;
  options?: string[];
  label: { es: string; en: string };
  description: { es: string; en: string };
}

/** Los ajustes del servidor simulado: lo guardado en la BD, el valor inicial de `.env` y ganchos para fallos. */
export const settingsState = {
  db: new Map<string, StoredSetting>(),
  /** El valor inicial de `.env` (solo los que se definieron). */
  env: {} as Record<string, unknown>,
  /** Muestra además ajustes de tipo string, number y enum. */
  demo: false,
  /** Peticiones de escritura recibidas. */
  writes: [] as { method: string; key: string; value?: unknown }[],
  /** Si es 500, la próxima escritura devuelve 500. */
  failNextWrite: false,
  reset() {
    this.db.clear();
    this.env = {};
    this.demo = false;
    this.writes = [];
    this.failNextWrite = false;
  },
};

/** Los roles del servidor simulado (mutables), con ganchos para provocar fallos. */
export const rolesState = {
  items: seedRoles(),
  /** Mientras esté cerrada la compuerta, las escrituras de roles no responden. */
  gate: null as Promise<void> | null,
  release: null as (() => void) | null,
  hold(): () => void {
    this.gate = new Promise<void>((resolve) => {
      this.release = resolve;
    });
    return () => this.release?.();
  },
  /** Si es 500, la próxima escritura de roles devuelve 500. */
  failNextWrite: false,
  reset() {
    this.items = seedRoles();
    this.release?.();
    this.gate = null;
    this.release = null;
    this.failNextWrite = false;
  },
};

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
  [ADMIN, SUPPORT, NOBODY, MANAGER, SETTINGS_READER].map((account) => [account.email, account.me]),
);

/** El estado del servidor simulado. Una instancia por archivo de pruebas; `reset()` entre pruebas. */
export function createBackend() {
  const accounts: Account[] = [ADMIN, SUPPORT, NOBODY, MANAGER, SETTINGS_READER];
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
    /** El `Accept-Language` de cada petición autenticada, en orden. */
    languages: [] as (string | null)[],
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
  /** Cuentas desactivadas (correo). */
  const inactive = new Set<string>();

  const countUsers = (roleName: string) =>
    usersState.items.filter((user) => user.roles.includes(roleName)).length;
  const withUserCounts = () =>
    rolesState.items.map((role) => ({ ...role, userCount: countUsers(role.name) }));
  /** Los permisos efectivos de una lista de roles: SUPER_ADMIN los tiene todos. */
  const effectivePermissions = (roleNames: string[]) =>
    roleNames.includes("SUPER_ADMIN")
      ? [...ALL_PERMISSIONS]
      : [
          ...new Set(
            rolesState.items
              .filter((role) => roleNames.includes(role.name))
              .flatMap((role) => role.permissions),
          ),
        ];
  /**
   * El backend aplica los cambios de roles al instante: las cuentas con sesión (las que también están en
   * la lista de usuarios) reciben sus roles y permisos nuevos en el siguiente `GET /auth/me`.
   */
  const recomputeAccess = () => {
    for (const account of accounts) {
      const row = usersState.items.find((user) => user.publicId === account.me.user.publicId);
      if (!row) continue;
      account.me = {
        ...account.me,
        roles: row.roles,
        permissions: effectivePermissions(row.roles),
      };
    }
  };
  const allDefs = (): SettingDef[] =>
    settingsState.demo ? [...SETTING_DEFS, ...DEMO_DEFS] : SETTING_DEFS;
  /** El ajuste tal como lo devuelve la API: valor vigente (BD → .env → default), origen, textos y avisos. */
  const settingView = (key: string, language: "es" | "en") => {
    const def = allDefs().find((item) => item.key === key)!;
    const stored = settingsState.db.get(key);
    const fromEnv = settingsState.env[key];
    const source = stored ? "db" : fromEnv !== undefined ? "env" : "default";
    const value = stored ? stored.value : fromEnv !== undefined ? fromEnv : def.default;
    const view: Record<string, unknown> = {
      key,
      group: def.group,
      type: def.type,
      value,
      default: def.default,
      source,
      label: def.label[language],
      description: def.description[language],
      updatedAt: stored?.updatedAt ?? null,
      updatedBy: stored?.updatedBy ?? null,
    };
    if (def.envVar) view.envVar = def.envVar;
    if (def.options) view.options = def.options;
    if (def.type === "role") {
      const role = rolesState.items.find((item) => item.publicId === value);
      view.valueLabel = role?.name ?? null;
      if (typeof value === "string") {
        if (!role) view.warning = "UNKNOWN_ROLE";
        else if (role.isSystem) view.warning = "SYSTEM_ROLE_NOT_ALLOWED";
        else if (role.permissions.some((permission) => !permission.endsWith(":read")))
          view.warning = "ROLE_NOT_READ_ONLY";
      }
    }
    return view;
  };

  const writeFailure = () => {
    if (!rolesState.failNextWrite) return null;
    rolesState.failNextWrite = false;
    return problem(500, "INTERNAL_ERROR");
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
  const guard = (
    request: Request,
    permission?: string,
    options: { allowPending?: boolean } = {},
  ) => {
    state.languages.push(request.headers.get("accept-language"));
    const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "");
    if (bearer && stale.has(bearer)) return { error: problem(401, "PASSWORD_CHANGED") };
    const account = accountOf(request);
    if (!account) return { error: problem(401, "UNAUTHENTICATED") };
    if (inactive.has(account.email)) return { error: problem(403, "ACCOUNT_INACTIVE") };
    // Con la marca de cambio obligatorio solo pasan /auth/me, el cambio de contraseña, refresh y logout.
    if (account.me.user.mustChangePassword && !options.allowPending)
      return { error: problem(403, "PASSWORD_CHANGE_REQUIRED") };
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
      if (inactive.has(state.cookie)) return problem(403, "ACCOUNT_INACTIVE");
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
      state.requests.push({ method: "GET", path: "/auth/me", search: "" });
      const { account, error } = guard(request, undefined, { allowPending: true });
      return error ?? HttpResponse.json(account!.me);
    }),

    // El registro público es un ajuste: si se cambia en /settings, /auth/config lo refleja.
    http.get(`${API}/auth/config`, () => {
      const stored = settingsState.db.get("public_registration");
      const publicRegistration =
        stored !== undefined ? stored.value === true : state.config.publicRegistration;
      return HttpResponse.json({ ...state.config, publicRegistration });
    }),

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
      const { account, error } = guard(request, undefined, { allowPending: true });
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
      account!.me = { ...account!.me, user: { ...account!.me.user, mustChangePassword: false } };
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
        (id) => !rolesState.items.some((role) => role.publicId === id),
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
          (body.roleIds ?? []).map(
            (id) => rolesState.items.find((r) => r.publicId === id)?.name ?? "",
          ),
        ),
        email: body.email,
        firstName: body.firstName,
        lastName: body.lastName,
        createdAt: new Date().toISOString(),
        // El alta por un administrador deja la marca de cambio obligatorio (jwt).
        mustChangePassword: true,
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
      return error ?? runList(withUserCounts(), url, rolesSpec);
    }),

    http.get(`${API}/settings`, ({ request }) => {
      const { error } = guard(request, "settings:read");
      if (error) return error;
      const language = request.headers.get("accept-language")?.startsWith("en") ? "en" : "es";
      state.requests.push({
        method: "GET",
        path: "/settings",
        search: request.headers.get("accept-language") ?? "",
      });
      return HttpResponse.json({
        data: allDefs().map((def) => settingView(def.key, language)),
      });
    }),

    http.patch(`${API}/settings/:key`, async ({ request, params }) => {
      const { account, error } = guard(request, "settings:manage");
      if (error) return error;
      const key = String(params.key);
      const body = (await request.json()) as { value?: unknown };
      settingsState.writes.push({ method: "PATCH", key, value: body.value });
      if (settingsState.failNextWrite) {
        settingsState.failNextWrite = false;
        return problem(500, "INTERNAL_ERROR");
      }
      const def = allDefs().find((item) => item.key === key);
      if (!def) return problem(404, "SETTING_NOT_FOUND");
      const invalid = (code: string) =>
        problem(400, "VALIDATION_ERROR", [{ field: "value", code }]);
      if (def.type === "boolean" && typeof body.value !== "boolean")
        return invalid("INVALID_SETTING_VALUE");
      if (def.type === "string" && (typeof body.value !== "string" || body.value.length > 20))
        return invalid("INVALID_SETTING_VALUE");
      if (
        def.type === "number" &&
        (typeof body.value !== "number" || body.value < 1 || body.value > 100)
      )
        return invalid("INVALID_SETTING_VALUE");
      if (def.type === "enum" && !def.options?.includes(String(body.value)))
        return invalid("INVALID_SETTING_VALUE");
      if (def.type === "role" && body.value !== null) {
        if (typeof body.value !== "string") return invalid("INVALID_SETTING_VALUE");
        const role = rolesState.items.find((item) => item.publicId === body.value);
        if (!role) return invalid("UNKNOWN_ROLE");
        if (role.isSystem) return invalid("SYSTEM_ROLE_NOT_ALLOWED");
        if (role.permissions.some((permission) => !permission.endsWith(":read")))
          return invalid("ROLE_NOT_READ_ONLY");
      }
      settingsState.db.set(key, {
        value: body.value,
        updatedAt: new Date().toISOString(),
        updatedBy: account ? { publicId: account.me.user.publicId, email: account.email } : null,
      });
      const language = request.headers.get("accept-language")?.startsWith("en") ? "en" : "es";
      return HttpResponse.json({ setting: settingView(key, language) });
    }),

    http.delete(`${API}/settings/:key`, ({ request, params }) => {
      const { error } = guard(request, "settings:manage");
      if (error) return error;
      const key = String(params.key);
      settingsState.writes.push({ method: "DELETE", key });
      if (!allDefs().some((item) => item.key === key)) return problem(404, "SETTING_NOT_FOUND");
      settingsState.db.delete(key);
      const language = request.headers.get("accept-language")?.startsWith("en") ? "en" : "es";
      return HttpResponse.json({ setting: settingView(key, language) });
    }),

    http.get(`${API}/permissions`, ({ request }) => {
      const { error } = guard(request, "roles:read");
      if (error) return error;
      const language = request.headers.get("accept-language")?.startsWith("en") ? "en" : "es";
      state.requests.push({
        method: "GET",
        path: "/permissions",
        search: request.headers.get("accept-language") ?? "",
      });
      return HttpResponse.json({ groups: permissionGroups(language) });
    }),

    http.post(`${API}/roles`, async ({ request }) => {
      const { error } = guard(request, "roles:manage");
      if (error) return error;
      const body = (await request.json()) as {
        name: string;
        description?: string | null;
        permissions?: string[];
      };
      usersState.requests.push({ method: "POST", path: "/roles", body });
      await rolesState.gate;
      const failure = writeFailure();
      if (failure) return failure;
      const unknown = (body.permissions ?? []).filter((key) => !ALL_PERMISSIONS.includes(key));
      if (unknown.length > 0)
        return problem(
          400,
          "UNKNOWN_PERMISSION",
          unknown.map((key) => ({ field: "permissions", code: key })),
        );
      if (rolesState.items.some((r) => r.name.toLowerCase() === body.name.toLowerCase()))
        return problem(409, "ROLE_NAME_TAKEN");
      const now = new Date().toISOString();
      const role: Role = {
        publicId: `role-${100 + rolesState.items.length}`,
        name: body.name,
        description: body.description ?? null,
        isSystem: false,
        permissions: body.permissions ?? [],
        userCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      rolesState.items.push(role);
      return HttpResponse.json({ role }, { status: 201 });
    }),

    http.patch(`${API}/roles/:id`, async ({ request, params }) => {
      const { error } = guard(request, "roles:manage");
      if (error) return error;
      const body = (await request.json()) as Partial<
        Pick<Role, "name" | "description" | "permissions">
      >;
      usersState.requests.push({ method: "PATCH", path: `/roles/${String(params.id)}`, body });
      await rolesState.gate;
      const failure = writeFailure();
      if (failure) return failure;
      const role = rolesState.items.find((r) => r.publicId === params.id);
      if (!role) return problem(404, "ROLE_NOT_FOUND");
      if (role.isSystem) return problem(403, "SYSTEM_ROLE_IMMUTABLE");
      const unknown = (body.permissions ?? []).filter((key) => !ALL_PERMISSIONS.includes(key));
      if (unknown.length > 0)
        return problem(
          400,
          "UNKNOWN_PERMISSION",
          unknown.map((key) => ({ field: "permissions", code: key })),
        );
      if (
        body.name !== undefined &&
        rolesState.items.some(
          (r) => r.publicId !== role.publicId && r.name.toLowerCase() === body.name?.toLowerCase(),
        )
      )
        return problem(409, "ROLE_NAME_TAKEN");
      const previousName = role.name;
      Object.assign(role, body, { updatedAt: new Date().toISOString() });
      // Un cambio de nombre llega a los usuarios que tienen el rol.
      for (const user of usersState.items) {
        user.roles = user.roles.map((name) => (name === previousName ? role.name : name));
      }
      recomputeAccess();
      return HttpResponse.json({ role: { ...role, userCount: countUsers(role.name) } });
    }),

    http.delete(`${API}/roles/:id`, async ({ request, params }) => {
      const { error } = guard(request, "roles:manage");
      if (error) return error;
      usersState.requests.push({ method: "DELETE", path: `/roles/${String(params.id)}` });
      await rolesState.gate;
      const failure = writeFailure();
      if (failure) return failure;
      const role = rolesState.items.find((r) => r.publicId === params.id);
      if (!role) return problem(404, "ROLE_NOT_FOUND");
      if (role.isSystem) return problem(403, "SYSTEM_ROLE_IMMUTABLE");
      rolesState.items = rolesState.items.filter((r) => r.publicId !== role.publicId);
      // El backend se lo quita a todos los usuarios que lo tenían.
      for (const user of usersState.items) user.roles = user.roles.filter((n) => n !== role.name);
      recomputeAccess();
      return new HttpResponse(null, { status: 204 });
    }),

    http.put(`${API}/users/:id/roles`, async ({ request, params }) => {
      const { account, error } = guard(request, "roles:assign");
      if (error) return error;
      const { roleIds } = (await request.json()) as { roleIds: string[] };
      usersState.requests.push({
        method: "PUT",
        path: `/users/${String(params.id)}/roles`,
        body: { roleIds },
      });
      await rolesState.gate;
      const failure = writeFailure();
      if (failure) return failure;
      const user = usersState.items.find((u) => u.publicId === params.id);
      if (!user) return problem(404, "USER_NOT_FOUND");
      const chosen = rolesState.items.filter((r) => roleIds.includes(r.publicId));
      if (chosen.length !== roleIds.length)
        return problem(400, "UNKNOWN_ROLE", [{ field: "roleIds", code: "UNKNOWN_ROLE" }]);
      const touchesAdmin =
        user.roles.includes("SUPER_ADMIN") !== chosen.some((r) => r.name === "SUPER_ADMIN");
      if (touchesAdmin && !account?.me.roles.includes("SUPER_ADMIN"))
        return problem(403, "SUPER_ADMIN_REQUIRED");
      if (user.roles.includes("SUPER_ADMIN") && !chosen.some((r) => r.name === "SUPER_ADMIN")) {
        const admins = usersState.items.filter(
          (u) => u.status === "ACTIVE" && u.roles.includes("SUPER_ADMIN"),
        );
        if (admins.length <= 1) return problem(409, "LAST_SUPER_ADMIN");
      }
      user.roles = chosen.map((r) => r.name);
      recomputeAccess();
      return HttpResponse.json({
        roles: user.roles,
        permissions: effectivePermissions(user.roles),
      });
    }),
  ];

  return {
    handlers,
    state,
    /** El administrador pone (o quita) la marca de cambio obligatorio a esa cuenta, con su sesión abierta. */
    requirePasswordChange(account: Account, on = true) {
      account.me = { ...account.me, user: { ...account.me.user, mustChangePassword: on } };
    },
    /** Deja la cookie de refresh como si esa cuenta ya hubiera entrado en una visita anterior. */
    signInCookie(account: Account) {
      state.cookie = account.email;
    },
    /** Desactiva la cuenta en otro sitio: desde ya, el backend responde 403 a su token y a su cookie. */
    deactivate(account: Account) {
      inactive.add(account.email);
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
      rolesState.reset();
      settingsState.reset();
      state.refreshDelayMs = 0;
      state.refreshFailure = null;
      state.rateLimited = false;
      state.languages = [];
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
      inactive.clear();
    },
  };
}

export const backend = createBackend();
