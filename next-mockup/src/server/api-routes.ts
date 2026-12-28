import "server-only";
import {
  createRoleBody,
  createUserBody,
  registerBody,
  settingBody,
  updateMeBody,
  updateRoleBody,
  updateUserBody,
  userRolesBody,
  userStatusBody,
} from "./api-bodies";
import type { BodySpec } from "./read-body";

export interface ApiRoute {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Lo que pide el navegador, exacto. Lo único variable es un identificador, y solo con su forma (`PARAMS`). */
  public: `/api/${string}`;
  /** A qué ruta de la API va. Es también lo que sale en los registros, sin el identificador. */
  target: `/${string}`;
  /** La única credencial que se reenvía. */
  credential: "bearer" | "session";
  /** El cuerpo que admite. Si falta, la ruta no usa ninguno y no se lee. */
  body?: BodySpec;
  /** Crea la sesión: con ella se pone también el idioma del perfil. */
  opensSession?: boolean;
  /** Aunque la API falle, la cookie de este navegador se borra. */
  alwaysEndsSession?: boolean;
}

const KB = 1024;

/** Todo lo que el navegador puede pedirle a la API a través de esta web. Lo que no está aquí no existe. */
export const API_ROUTES: readonly ApiRoute[] = [
  {
    method: "POST",
    public: "/api/auth/session",
    target: "/auth/session",
    credential: "bearer",
    opensSession: true,
  },
  {
    method: "POST",
    public: "/api/auth/logout",
    target: "/auth/logout",
    credential: "session",
    alwaysEndsSession: true,
  },
  // Si la API falla no se borra nada: decir que se cerró en todas partes sin saberlo sería peor.
  {
    method: "POST",
    public: "/api/auth/logout-all",
    target: "/auth/logout-all",
    credential: "session",
  },
  {
    method: "POST",
    public: "/api/auth/register",
    target: "/auth/register",
    // La persona aún no existe en la API: su ID token es lo único que la identifica.
    credential: "bearer",
    body: { schema: registerBody, maxBytes: 4 * KB },
  },
  // El perfil propio: la API sabe de quién es por la cookie.
  {
    method: "PATCH",
    public: "/api/auth/me",
    target: "/auth/me",
    credential: "session",
    body: { schema: updateMeBody, maxBytes: 4 * KB },
  },
  {
    method: "POST",
    public: "/api/users",
    target: "/users",
    credential: "session",
    body: { schema: createUserBody, maxBytes: 8 * KB },
  },
  {
    method: "PATCH",
    public: "/api/users/{id}",
    target: "/users/{id}",
    credential: "session",
    body: { schema: updateUserBody, maxBytes: 4 * KB },
  },
  {
    method: "PATCH",
    public: "/api/users/{id}/status",
    target: "/users/{id}/status",
    credential: "session",
    body: { schema: userStatusBody, maxBytes: 1 * KB },
  },
  {
    method: "PUT",
    public: "/api/users/{id}/roles",
    target: "/users/{id}/roles",
    credential: "session",
    body: { schema: userRolesBody, maxBytes: 8 * KB },
  },
  {
    method: "POST",
    public: "/api/roles",
    target: "/roles",
    credential: "session",
    body: { schema: createRoleBody, maxBytes: 16 * KB },
  },
  {
    method: "PATCH",
    public: "/api/roles/{id}",
    target: "/roles/{id}",
    credential: "session",
    body: { schema: updateRoleBody, maxBytes: 16 * KB },
  },
  { method: "DELETE", public: "/api/roles/{id}", target: "/roles/{id}", credential: "session" },
  {
    method: "PATCH",
    public: "/api/settings/{key}",
    target: "/settings/{key}",
    credential: "session",
    body: { schema: settingBody, maxBytes: 4 * KB },
  },
  // Quita el valor guardado: el ajuste vuelve al de la configuración o al de por defecto.
  {
    method: "DELETE",
    public: "/api/settings/{key}",
    target: "/settings/{key}",
    credential: "session",
  },
];

/** Qué puede ir en cada hueco. Sin `%`, puntos ni barras: no hay forma de salirse de la ruta. */
const PARAMS: Record<string, RegExp> = {
  "{id}": /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
  // Como los declara la API (`public_registration`), hasta 64 letras.
  "{key}": /^(?=.{1,64}$)[a-z][a-z0-9]*(_[a-z0-9]+)*$/,
};

/** La ruta de la API para esa dirección, con los huecos ya rellenos, o `undefined` si no corresponde. */
export function targetFor(route: ApiRoute, pathname: string): `/${string}` | undefined {
  const expected = route.public.split("/");
  const actual = pathname.split("/");
  if (actual.length !== expected.length) return undefined;
  let target: string = route.target;
  for (const [i, part] of expected.entries()) {
    const value = actual[i] as string;
    const pattern = PARAMS[part];
    if (!(pattern ? pattern.test(value) : part === value)) return undefined;
    if (pattern) target = target.replace(part, value);
  }
  return target as `/${string}`;
}
