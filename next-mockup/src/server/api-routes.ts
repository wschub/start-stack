import "server-only";

export interface ApiRoute {
  method: "GET" | "POST";
  /** Lo que pide el navegador, exacto. */
  public: `/api/${string}`;
  /** A qué ruta de la API va: una constante, nunca lo que escribió el navegador. */
  target: `/${string}`;
  /** La única credencial que se reenvía. */
  credential: "bearer" | "session";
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
];
