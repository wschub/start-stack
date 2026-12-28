import { ApiError, networkError, toApiError } from "./errors";

interface Options {
  /** Solo para las rutas que identifican con el ID token. En las demás basta la cookie, que envía el navegador. */
  idToken?: string;
  body?: unknown;
}

/** Lo único que el navegador llama de este servidor: las rutas de `src/server/api-routes.ts`. */
export async function mutate(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: `/api/${string}`,
  { idToken, body }: Options = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        "X-CSRF-Protection": "1",
        ...(idToken === undefined ? {} : { Authorization: `Bearer ${idToken}` }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
    });
  } catch (error) {
    throw networkError(error);
  }
  if (response.ok) return response;
  const error = await toApiError(response);
  // La sesión terminó: a la entrada, y de vuelta aquí. Con el ID token es otra cosa: el fallo es de quien intenta entrar.
  if (response.status === 401 && idToken === undefined) {
    const from = `${window.location.pathname}${window.location.search}`;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- carga completa: vacía el router
    window.location.assign(`/login?${new URLSearchParams({ from })}`);
  }
  // Este servidor contesta, pero la API no: para quien mira es lo mismo que no tener conexión.
  if (response.status >= 502) throw new ApiError(response.status, "NETWORK_ERROR", error.code);
  throw error;
}
