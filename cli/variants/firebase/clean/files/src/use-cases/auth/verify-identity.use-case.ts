import type { UseCase } from "../use-case.ts";
import { toAuthError } from "./identity-errors.ts";
import type { AccessTokenVerifier, VerifiedIdentity } from "./ports/identity-provider.ts";

/** Verifica un ID token con el proveedor de identidad. Se usa en el registro, donde el usuario local aún no existe. */
export class VerifyIdentity implements UseCase<string, VerifiedIdentity> {
  private readonly accessTokens: AccessTokenVerifier;

  constructor(deps: { accessTokens: AccessTokenVerifier }) {
    this.accessTokens = deps.accessTokens;
  }

  async execute(token: string): Promise<VerifiedIdentity> {
    try {
      return await this.accessTokens.verifyIdToken(token);
    } catch (error) {
      throw toAuthError(error);
    }
  }
}
