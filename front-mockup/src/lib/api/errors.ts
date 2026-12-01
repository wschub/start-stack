/** Un error de validación de un campo, como lo devuelve la API: `errors: [{ field, code }]`. */
export interface FieldError {
  field: string;
  code: string;
}

/** El cuerpo de error de la API (`application/problem+json`). Ver docs/list-contract.md. */
interface ProblemBody {
  status?: number;
  code?: string;
  detail?: string;
  message?: string;
  errors?: unknown;
}

/** Todo fallo de una petición, normalizado: nunca se propaga un `Response` ni un JSON crudo. */
export class ApiError extends Error {
  readonly status: number;
  /** Código estable de la API (`INVALID_CREDENTIALS`, `VALIDATION_ERROR`…); `NETWORK_ERROR` sin respuesta. */
  readonly code: string;
  readonly errors: FieldError[];

  constructor(status: number, code: string, detail: string, errors: FieldError[] = []) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
  }

  /** Los errores de un campo concreto (para pintarlos junto al input). */
  fieldErrors(field: string): FieldError[] {
    return this.errors.filter((error) => error.field === field);
  }
}

function toFieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { field, code } = item as { field?: unknown; code?: unknown };
    return typeof field === "string" && typeof code === "string" ? [{ field, code }] : [];
  });
}

/** Convierte una respuesta no exitosa en un `ApiError`, aunque el cuerpo no sea JSON. */
export async function toApiError(response: Response): Promise<ApiError> {
  let body: ProblemBody = {};
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === "object" && parsed !== null) body = parsed as ProblemBody;
  } catch {
    // Sin cuerpo JSON (un proxy, un 502…): se usa el estado HTTP.
  }
  return new ApiError(
    response.status,
    typeof body.code === "string" ? body.code : `HTTP_${response.status}`,
    body.detail ?? body.message ?? response.statusText,
    toFieldErrors(body.errors),
  );
}

export const networkError = (cause: unknown): ApiError =>
  new ApiError(0, "NETWORK_ERROR", cause instanceof Error ? cause.message : "Network error");
