import { AppError } from "../../entities/errors/app-error.ts";
import type { UseCase } from "../use-case.ts";
import type { UserRepository } from "../users/ports/user.repository.ts";
import { type PublicUser, toPublicUser } from "../users/public-user.ts";
import type { AccessTokenVerifier } from "./ports/identity-provider.ts";
import { VerifyIdentity } from "./verify-identity.use-case.ts";

/**
 * Averigua quién hace la petición a partir de su ID token: el proveedor lo verifica y el usuario local se
 * busca por uid en cada petición, así una cuenta inactiva deja de entrar aunque su token siga vigente. Los
 * permisos no vienen del token: se consultan en la base.
 */
export class IdentifyUser implements UseCase<string, PublicUser> {
  private readonly verify: VerifyIdentity;
  private readonly users: UserRepository;

  constructor(deps: { accessTokens: AccessTokenVerifier; users: UserRepository }) {
    this.verify = new VerifyIdentity({ accessTokens: deps.accessTokens });
    this.users = deps.users;
  }

  async execute(accessToken: string): Promise<PublicUser> {
    const identity = await this.verify.execute(accessToken);
    const user = await this.users.findByFirebaseUid(identity.uid);
    if (!user) throw new AppError("unauthenticated", { code: "USER_NOT_REGISTERED" });
    if (!user.isActive()) throw new AppError("forbidden", { code: "ACCOUNT_INACTIVE" });
    return toPublicUser(user);
  }
}
