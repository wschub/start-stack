/** Tipos de las respuestas de la API (escritos a mano a partir del backend). */

export interface User {
  publicId: string;
  email: string;
  firstName: string;
  lastName: string;
  countryDefault: string | null;
  mobilePhone: string | null;
  locale: string;
  status: "ACTIVE" | "INACTIVE" | string;
  createdAt: string;
}

/** Un elemento de `GET /users`: el usuario con los nombres de sus roles. */
export interface UserListItem extends User {
  roles: string[];
}

export interface Role {
  publicId: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

/** Respuesta de `POST /auth/login`. El refresh token viaja en una cookie HttpOnly, no aquí. */
export interface LoginResponse {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: User;
}

/** Respuesta de `POST /auth/refresh`. */
export interface RefreshResponse {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

/** Respuesta de `GET /auth/me`: el perfil más lo que hace falta para mostrar u ocultar secciones. */
export interface MeResponse {
  user: User;
  roles: string[];
  permissions: string[];
}
