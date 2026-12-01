import type { User } from "../domain/entities/user.entity.ts";

export interface PublicUser {
  publicId: string;
  email: string;
  firstName: string;
  lastName: string;
  countryDefault: string | null;
  mobilePhone: string | null;
  locale: string;
  status: string;
  /** `true`: debe cambiar la contraseña antes de usar el resto de la API (`POST /auth/password/change`). */
  mustChangePassword: boolean;
  createdAt: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    publicId: user.publicId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    countryDefault: user.countryDefault,
    mobilePhone: user.mobilePhone,
    locale: user.locale,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
  };
}
