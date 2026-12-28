import "server-only";

/** Lo único que se registra de una llamada a la API. Por su tipo no caben cabeceras, cookies ni cuerpos. */
export interface ApiFailure {
  method: string;
  /** Ruta de la API, sin parámetros de búsqueda ni identificadores. */
  path: string;
  reason: "timeout" | "network" | "redirect" | "server_error";
  status?: number;
  /** Código del sistema (`ECONNREFUSED`), nunca el mensaje ni el error original. */
  code?: string;
  requestId: string;
}

export function logApiFailure(failure: ApiFailure): void {
  const { method, path, reason, status, code, requestId } = failure;
  console.error(
    JSON.stringify({ event: "api_failure", method, path, reason, status, code, requestId }),
  );
}
