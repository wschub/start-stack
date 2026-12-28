import { ApiError } from "@/lib/api/errors";

/**
 * La única tabla de códigos `auth/*` del SDK: cada uno se convierte en el mismo error que daría la API, así
 * que las pantallas no distinguen de dónde viene. Un código nuevo se añade aquí y en su prueba.
 */
export const FIREBASE_ERRORS: Record<string, { status: number; code: string }> = {
  "auth/user-disabled": { status: 403, code: "ACCOUNT_INACTIVE" },
  "auth/invalid-credential": { status: 401, code: "INVALID_CREDENTIALS" },
  "auth/wrong-password": { status: 401, code: "INVALID_CREDENTIALS" },
  "auth/user-not-found": { status: 401, code: "INVALID_CREDENTIALS" },
  "auth/invalid-email": { status: 401, code: "INVALID_CREDENTIALS" },
  "auth/too-many-requests": { status: 429, code: "TOO_MANY_REQUESTS" },
  "auth/network-request-failed": { status: 0, code: "NETWORK_ERROR" },
  "auth/email-already-in-use": { status: 409, code: "EMAIL_ALREADY_EXISTS" },
  "auth/unverified-email": { status: 403, code: "EMAIL_NOT_VERIFIED" },
  "auth/weak-password": { status: 400, code: "PASSWORD_POLICY" },
  "auth/password-does-not-meet-requirements": { status: 400, code: "PASSWORD_POLICY" },
};

/** Con estos, pedir un token significa que la sesión ya no existe: no es un fallo pasajero. */
const SESSION_OVER = new Set([
  "auth/user-disabled",
  "auth/user-token-expired",
  "auth/invalid-user-token",
  "auth/user-not-found",
]);

const codeOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";

export const isSessionOver = (error: unknown): boolean => SESSION_OVER.has(codeOf(error));

export function toAuthError(error: unknown): unknown {
  const known = FIREBASE_ERRORS[codeOf(error)];
  return known ? new ApiError(known.status, known.code, codeOf(error)) : error;
}
