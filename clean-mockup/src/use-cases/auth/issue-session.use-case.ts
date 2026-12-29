import type { UseCase } from "../use-case.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { hashRefreshToken } from "../../entities/rules/refresh-token-hash.ts";
import type { RefreshTokenRepository } from "./ports/refresh-token.repository.ts";
import type { AccessTokenService } from "./ports/access-token-service.ts";
import { AppError } from "../../entities/errors/app-error.ts";
import type { RefreshToken } from "../../entities/refresh-token.ts";

/** Quién ha demostrado su contraseña y cuál era (su hash). Va de un caso de uso a otro, nunca en una respuesta. */
export interface VerifiedPassword {
  publicId: string;
  passwordHash: string;
}

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface IssueSessionDeps {
  tokens: RefreshTokenRepository;
  accessTokens: AccessTokenService;
  refreshTtlSeconds: number;
  now?: () => Date;
  generateToken?: () => string;
}

export class IssueSession implements UseCase<VerifiedPassword, SessionTokens> {
  private readonly tokens: RefreshTokenRepository;
  private readonly accessTokens: AccessTokenService;
  private readonly refreshTtlSeconds: number;
  private readonly now: () => Date;
  private readonly generateToken: () => string;

  constructor(deps: IssueSessionDeps) {
    this.tokens = deps.tokens;
    this.accessTokens = deps.accessTokens;
    this.refreshTtlSeconds = deps.refreshTtlSeconds;
    this.now = deps.now ?? (() => new Date());
    this.generateToken = deps.generateToken ?? (() => randomBytes(32).toString("base64url"));
  }

  /**
   * Abre una sesión para quien acaba de demostrar su contraseña. `passwordHash` es la que se comprobó: si ha cambiado
   * mientras tanto, la sesión no se abre.
   */
  async execute(user: VerifiedPassword): Promise<SessionTokens> {
    const { refreshToken, token } = this.newToken(user.publicId, randomUUID());
    if (!(await this.tokens.open(token, user.passwordHash))) {
      throw new AppError("unauthenticated", { code: "INVALID_CREDENTIALS" });
    }
    return this.withAccessToken(refreshToken, token);
  }

  /** Cambia un token por el siguiente de su familia. Devuelve null si ya se había usado o la sesión se cerró. */
  async renew(current: RefreshToken): Promise<SessionTokens | null> {
    const { refreshToken, token } = this.newToken(current.userPublicId, current.familyId);
    const renewed = await this.tokens.rotate(current.tokenHash, token, token.createdAt);
    return renewed ? this.withAccessToken(refreshToken, token) : null;
  }

  private newToken(userPublicId: string, familyId: string) {
    const createdAt = this.now();
    const refreshToken = this.generateToken();
    const token: RefreshToken = {
      tokenHash: hashRefreshToken(refreshToken),
      familyId,
      userPublicId,
      expiresAt: new Date(createdAt.getTime() + this.refreshTtlSeconds * 1000),
      usedAt: null,
      revokedAt: null,
      createdAt,
    };
    return { refreshToken, token };
  }

  private async withAccessToken(refreshToken: string, token: RefreshToken): Promise<SessionTokens> {
    const access = await this.accessTokens.issue(token.userPublicId);
    return {
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresInSeconds,
      refreshToken,
      refreshTokenExpiresAt: token.expiresAt,
    };
  }
}
