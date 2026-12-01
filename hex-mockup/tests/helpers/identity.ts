import request from "supertest";
import { composeApp } from "../../src/composition.ts";
import { loadEnv } from "../../src/config/env.ts";
import { type NewUserInput, User } from "../../src/modules/users/domain/entities/user.entity.ts";
import type { TestDatabase } from "./postgres.ts";

/**
 * Cómo las pruebas crean usuarios, escriben su cabecera de autenticación y arrancan la app compuesta.
 * Es lo único que cambia entre las variantes de autenticación del proyecto: las plantillas de
 * `start-stack add module` y de los patrones usan solo estas funciones.
 */

/** Un usuario de prueba, sin guardar. El correo por defecto es ana@example.com. */
export function makeUser(overrides: Partial<NewUserInput> = {}): User {
  return User.create({
    email: "ana@example.com",
    passwordHash: "x",
    firstName: "Ana",
    lastName: "Gómez",
    ...overrides,
  });
}

/** Cabecera `Authorization` con la que ese usuario entra en las pruebas con el doble de tokens. */
export function bearerFor(user: User): string {
  return `Bearer access:${user.publicId}`;
}

/** Datos para `prisma.user.create`, para pruebas que escriben directamente en la base. */
export function userRow(
  overrides: { publicId?: string; email?: string; firstName?: string; lastName?: string } = {},
) {
  return {
    email: "ana@example.com",
    passwordHash: "x",
    firstName: "Ana",
    lastName: "Gómez",
    ...overrides,
  };
}

/** La app compuesta, como arranca de verdad, contra la base de las pruebas. */
export function composeTestApp(databaseUrl: string, extraEnv: Record<string, string> = {}) {
  return composeApp(
    loadEnv({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: "0123456789abcdef0123456789abcdef-tests",
      LOG_LEVEL: "silent",
      ...extraEnv,
    }),
  );
}

/** Crea un superadministrador en la app compuesta y devuelve la cabecera con la que entra. */
export async function superAdminAuth(
  composed: ReturnType<typeof composeTestApp>,
  _db: TestDatabase,
): Promise<string> {
  const password = "una-clave-bastante-larga";
  await composed.createSuperAdmin.execute({
    email: "root@example.com",
    password,
    firstName: "Root",
    lastName: "Admin",
  });
  const login = await request(composed.app)
    .post("/auth/login")
    .send({ email: "root@example.com", password });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  return `Bearer ${login.body.accessToken as string}`;
}

/**
 * Registra una cuenta por la API pública (`POST /auth/register`) y devuelve la respuesta y, si salió bien, la
 * cabecera con la que esa cuenta entra después.
 */
export async function registerAccount(
  composed: ReturnType<typeof composeTestApp>,
  email: string,
): Promise<{ response: request.Response; auth: string | null }> {
  const password = "una-clave-bastante-larga";
  const response = await request(composed.app)
    .post("/auth/register")
    .send({ email, password, firstName: "Nora", lastName: "Nueva" });
  if (response.status !== 201) return { response, auth: null };
  const login = await request(composed.app).post("/auth/login").send({ email, password });
  return { response, auth: `Bearer ${login.body.accessToken as string}` };
}
