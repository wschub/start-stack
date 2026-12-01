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
