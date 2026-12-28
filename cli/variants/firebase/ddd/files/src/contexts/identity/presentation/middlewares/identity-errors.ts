import { AppError } from "../../../../shared/errors/app-error.ts";
import {
  type IdentityErrorReason,
  IdentityProviderError,
} from "../../application/ports/identity-provider.ts";

const CODES: Partial<Record<IdentityErrorReason, string>> = {
  "token-expired": "TOKEN_EXPIRED",
  "token-malformed": "MALFORMED_TOKEN",
  "token-invalid": "INVALID_TOKEN",
};

/**
 * Un token que el proveedor rechaza es un 401. Cualquier otro fallo (red, credenciales del servidor,
 * base de datos) se deja pasar tal cual para que responda 500: no es culpa de quien llama.
 */
export function toAuthError(error: unknown): unknown {
  if (error instanceof IdentityProviderError) {
    return new AppError("unauthenticated", {
      code: CODES[error.reason] ?? "INVALID_TOKEN",
      cause: error,
    });
  }
  return error;
}

const SESSION_CODES: Partial<Record<IdentityErrorReason, string>> = {
  "token-expired": "SESSION_EXPIRED",
};

/** Lo mismo para la cookie de sesión: el proveedor la rechaza (401) o algo falló y no se sabe (se deja pasar). */
export function toSessionError(error: unknown): unknown {
  if (error instanceof IdentityProviderError) {
    return new AppError("unauthenticated", {
      code: SESSION_CODES[error.reason] ?? "INVALID_SESSION",
      cause: error,
    });
  }
  return error;
}
