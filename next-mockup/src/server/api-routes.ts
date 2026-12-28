import "server-only";
import { registerBody } from "./api-bodies";
import type { BodySpec } from "./read-body";

export interface ApiRoute {
  method: "GET" | "POST";
  /** Lo que pide el navegador, exacto. */
  public: `/api/${string}`;
  /** A qué ruta de la API va: una constante, nunca lo que escribió el navegador. */
  target: `/${string}`;
  /** La única credencial que se reenvía. */
  credential: "bearer" | "session";
  /** El cuerpo que admite. Si falta, la ruta no usa ninguno y no se lee. */
  body?: BodySpec;
  /** Aunque la API falle, la cookie de este navegador se borra. */
  alwaysEndsSession?: boolean;
}

/** Todo lo que el navegador puede pedirle a la API a través de esta web. Lo que no está aquí no existe. */
export const API_ROUTES: readonly ApiRoute[] = [
  { method: "POST", public: "/api/auth/session", target: "/auth/session", credential: "bearer" },
  {
    method: "POST",
    public: "/api/auth/logout",
    target: "/auth/logout",
    credential: "session",
    alwaysEndsSession: true,
  },
  {
    method: "POST",
    public: "/api/auth/register",
    target: "/auth/register",
    // La persona aún no existe en la API: su ID token es lo único que la identifica.
    credential: "bearer",
    body: { schema: registerBody, maxBytes: 4 * 1024 },
  },
];
