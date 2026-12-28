import { describe, expect, it } from "vitest";
import { FIREBASE_ERRORS, toAuthError } from "@/features/auth/adapters/firebase-errors";
import { ApiError } from "@/lib/api/errors";
import { firebaseError } from "./fake-sdk";

describe("tabla de códigos auth/*", () => {
  it.each([
    ["auth/user-disabled", 403, "ACCOUNT_INACTIVE"],
    ["auth/invalid-credential", 401, "INVALID_CREDENTIALS"],
    ["auth/wrong-password", 401, "INVALID_CREDENTIALS"],
    ["auth/user-not-found", 401, "INVALID_CREDENTIALS"],
    ["auth/invalid-email", 401, "INVALID_CREDENTIALS"],
    ["auth/too-many-requests", 429, "TOO_MANY_REQUESTS"],
    ["auth/network-request-failed", 0, "NETWORK_ERROR"],
    ["auth/email-already-in-use", 409, "EMAIL_ALREADY_EXISTS"],
    ["auth/unverified-email", 403, "EMAIL_NOT_VERIFIED"],
    ["auth/weak-password", 400, "PASSWORD_POLICY"],
    ["auth/password-does-not-meet-requirements", 400, "PASSWORD_POLICY"],
  ])("%s → %s %s", (code, status, apiCode) => {
    const error = toAuthError(firebaseError(code));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, code: apiCode });
  });

  it("no hay códigos en la tabla sin su caso aquí", () => {
    expect(Object.keys(FIREBASE_ERRORS)).toHaveLength(11);
  });

  it("lo que no está en la tabla se deja como está", () => {
    const unknown = firebaseError("auth/otra-cosa");

    expect(toAuthError(unknown)).toBe(unknown);
    expect(toAuthError("texto")).toBe("texto");
  });
});
