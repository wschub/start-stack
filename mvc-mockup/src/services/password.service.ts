import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { PasswordResetMethod } from "../data/models/password-reset.ts";
import type { PasswordResetRepository } from "../data/repositories/password-reset.repository.ts";
import type { RefreshTokenRepository } from "../data/repositories/refresh-token.repository.ts";
import type { UserRepository } from "../data/repositories/user.repository.ts";
import { AppError } from "../lib/errors/app-error.ts";
import type { PasswordResetNotifier } from "../lib/notifications/password-reset-notifier.ts";
import type { PasswordHasher } from "../lib/security/password-hasher.ts";
import {
  hashResetCode,
  hashResetToken,
  MAX_RESET_CODE_ATTEMPTS,
  RESET_CODE_LENGTH,
  sameHash,
} from "../lib/security/password-reset-secret.ts";
import { assertPasswordPolicy } from "./password-policy.ts";

export type ResetPasswordInput =
  | { method: "link"; token: string; password: string }
  | { method: "code"; email: string; code: string; password: string };

export interface PasswordServiceDeps {
  users: UserRepository;
  resets: PasswordResetRepository;
  refreshTokens: RefreshTokenRepository;
  hasher: PasswordHasher;
  notifier: PasswordResetNotifier;
  linkTtlSeconds: number;
  codeTtlSeconds: number;
  now?: () => Date;
}

const invalidToken = () => new AppError("validation", { code: "INVALID_RESET_TOKEN" });
const invalidCode = () => new AppError("validation", { code: "INVALID_RESET_CODE" });

function generateCode(): string {
  return String(randomInt(0, 10 ** RESET_CODE_LENGTH)).padStart(RESET_CODE_LENGTH, "0");
}

/** Recuperación de contraseña: solicitud (enlace o código) y canje. */
export function createPasswordService(deps: PasswordServiceDeps) {
  const now = deps.now ?? (() => new Date());

  return {
    /**
     * No devuelve nada ni falla si el correo no existe o la cuenta está inactiva: quien llama no
     * debe poder averiguar qué correos están registrados.
     */
    async requestReset(input: { email: string; method: PasswordResetMethod }): Promise<void> {
      const user = await deps.users.findByEmail(input.email);
      if (!user || !user.isActive()) return;

      const at = now();
      const id = randomUUID();
      const isLink = input.method === "link";
      const secret = isLink ? randomBytes(32).toString("base64url") : generateCode();
      const ttlSeconds = isLink ? deps.linkTtlSeconds : deps.codeTtlSeconds;
      const expiresAt = new Date(at.getTime() + ttlSeconds * 1000);

      await deps.resets.replaceForUser({
        id,
        userPublicId: user.publicId,
        method: input.method,
        secretHash: isLink ? hashResetToken(secret) : hashResetCode(id, secret),
        expiresAt,
        usedAt: null,
        attempts: 0,
        createdAt: at,
      });
      await deps.notifier.notify({
        email: user.email,
        firstName: user.firstName,
        locale: user.locale,
        method: input.method,
        secret,
        expiresAt,
      });
    },

    /** Canjea el enlace o el código, cambia la contraseña y cierra todas las sesiones abiertas. */
    async resetPassword(input: ResetPasswordInput): Promise<void> {
      // Antes que nada: una contraseña débil no debe gastar el token ni un intento del código.
      assertPasswordPolicy(input.password);
      const at = now();
      const reset =
        input.method === "link"
          ? await findByToken(input.token, at)
          : await findByCode(input.email, input.code, at);

      const user = await deps.users.findByPublicId(reset.userPublicId);
      if (!user || !user.isActive()) throw input.method === "link" ? invalidToken() : invalidCode();

      const consumed = await deps.resets.markUsed(reset.id, at);
      if (!consumed) throw input.method === "link" ? invalidToken() : invalidCode();

      const passwordHash = await deps.hasher.hash(input.password);
      await deps.users.update(user.changePassword(passwordHash, () => at));
      // Quien recupera la cuenta puede haberla perdido: se cierran todas sus sesiones abiertas.
      await deps.refreshTokens.revokeAllForUser(user.publicId, at);
    },

    /** Borra las solicitudes ya expiradas y devuelve cuántas eran. */
    async purgeExpired(): Promise<number> {
      return deps.resets.deleteExpired(now());
    },
  };

  async function findByToken(token: string, at: Date) {
    const reset = await deps.resets.findBySecretHash(hashResetToken(token));
    if (!reset || reset.method !== "link" || reset.usedAt) throw invalidToken();
    if (reset.expiresAt.getTime() <= at.getTime()) throw invalidToken();
    return reset;
  }

  async function findByCode(email: string, code: string, at: Date) {
    const user = await deps.users.findByEmail(email);
    const reset = user ? await deps.resets.findForUser(user.publicId) : null;
    if (!reset || reset.method !== "code") throw invalidCode();

    // El intento se cuenta antes de comparar: así dos peticiones simultáneas no pueden probar más
    // códigos de los permitidos.
    const allowed = await deps.resets.registerAttempt(reset.id, MAX_RESET_CODE_ATTEMPTS, at);
    if (!allowed) throw invalidCode();
    if (!sameHash(reset.secretHash, hashResetCode(reset.id, code))) throw invalidCode();
    return reset;
  }
}

export type PasswordService = ReturnType<typeof createPasswordService>;
