import type {
  AccessToken,
  AccessTokenService,
} from "../../src/lib/security/access-token-service.ts";
import type { RefreshToken } from "../../src/data/models/refresh-token.ts";
import type { RefreshTokenRepository } from "../../src/data/repositories/refresh-token.repository.ts";

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  private readonly items = new Map<string, RefreshToken>();

  /** Cuántos tokens guarda (para comprobar purgas). */
  get size(): number {
    return this.items.size;
  }

  all(): RefreshToken[] {
    return [...this.items.values()];
  }

  async open(token: RefreshToken): Promise<boolean> {
    this.items.set(token.tokenHash, token);
    return true;
  }

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.items.get(tokenHash) ?? null;
  }

  async rotate(tokenHash: string, next: RefreshToken, at: Date): Promise<boolean> {
    const token = this.items.get(tokenHash);
    if (!token || token.usedAt || token.revokedAt) return false;
    this.items.set(tokenHash, { ...token, usedAt: at });
    this.items.set(next.tokenHash, next);
    return true;
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    for (const [hash, token] of this.items) {
      if (token.familyId === familyId && !token.revokedAt) {
        this.items.set(hash, { ...token, revokedAt: at });
      }
    }
  }

  async revokeAllForUser(userPublicId: string, at: Date): Promise<void> {
    for (const [hash, token] of this.items) {
      if (token.userPublicId === userPublicId && !token.revokedAt) {
        this.items.set(hash, { ...token, revokedAt: at });
      }
    }
  }

  async deleteExpired(before: Date): Promise<number> {
    let count = 0;
    for (const [hash, token] of this.items) {
      if (token.expiresAt.getTime() < before.getTime()) {
        this.items.delete(hash);
        count += 1;
      }
    }
    return count;
  }
}

export class FakeAccessTokenService implements AccessTokenService {
  async issue(subject: string): Promise<AccessToken> {
    return { token: `access:${subject}`, expiresInSeconds: 3600 };
  }

  async verify(token: string): Promise<{ subject: string; issuedAt: number }> {
    // Un token falso siempre es «de ahora»: nunca es anterior a un cambio de contraseña.
    return { subject: token.replace("access:", ""), issuedAt: Math.floor(Date.now() / 1000) };
  }
}
