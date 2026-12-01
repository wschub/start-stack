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
  /** Debe cambiar la contraseña antes de seguir (solo jwt). Ausente = `false`. */
  mustChangePassword?: boolean;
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
  /** Cuántos usuarios (activos o no) tienen el rol: borrarlo se lo quita a todos. */
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

/** `GET /permissions`: el catálogo agrupado por módulo, con la etiqueta en el idioma de la petición. */
export interface PermissionGroup {
  module: string;
  permissions: { key: string; label: string }[];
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

/** Respuesta de `GET /auth/config`: qué admite este backend (pública). */
export interface AuthConfig {
  authProvider: "jwt" | "firebase";
  publicRegistration: boolean;
  passwordReset: boolean;
  passwordChange: boolean;
}

/** Si no se puede leer la configuración, la app se queda con lo mínimo: solo iniciar sesión. */
export const FALLBACK_AUTH_CONFIG: AuthConfig = {
  authProvider: "jwt",
  publicRegistration: false,
  passwordReset: false,
  passwordChange: false,
};
