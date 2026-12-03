import { composeApp } from "../../src/composition.ts";
import { loadEnv } from "../../src/config/env.ts";
import { type NewUserInput, User } from "../../src/modules/users/domain/entities/user.entity.ts";
import request from "supertest";
import type { TestDatabase } from "./postgres.ts";
import { FakeIdentityProvider } from "./session-fakes.ts";

/**
 * Cómo las pruebas crean usuarios, escriben su cabecera de autenticación y arrancan la app compuesta.
 * Es lo único que cambia entre las variantes de autenticación del proyecto: las plantillas de
 * `start-stack add module` y de los patrones usan solo estas funciones.
 *
 * Variante firebase: el usuario se identifica por su uid de Firebase y el id del token de prueba es ese uid.
 */

/** El proveedor de identidad en memoria que usa la app compuesta de las pruebas. */
const identity = new FakeIdentityProvider();

/** Un usuario de prueba, sin guardar. El correo por defecto es ana@example.com. */
export function makeUser(overrides: Partial<NewUserInput> = {}): User {
  const email = overrides.email ?? "ana@example.com";
  return User.create({
    email,
    firebaseUid: `uid-${email}`,
    authProvider: "password",
    firstName: "Ana",
    lastName: "Gómez",
    ...overrides,
  });
}

/** Cabecera `Authorization` con la que ese usuario entra en las pruebas con el doble de tokens. */
export function bearerFor(user: User): string {
  return `Bearer ${identity.tokenFor(user.firebaseUid)}`;
}

/** Datos para `prisma.user.create`, para pruebas que escriben directamente en la base. */
export function userRow(
  overrides: { publicId?: string; email?: string; firstName?: string; lastName?: string } = {},
) {
  const email = overrides.email ?? "ana@example.com";
  return {
    email,
    firebaseUid: `uid-${email}`,
    authProvider: "password",
    firstName: "Ana",
    lastName: "Gómez",
    ...overrides,
  };
}

/** La app compuesta, como arranca de verdad, contra la base de las pruebas (con identidad en memoria). */
export function composeTestApp(databaseUrl: string, extraEnv: Record<string, string> = {}) {
  return composeApp(
    loadEnv({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      LOG_LEVEL: "silent",
      // La identidad es en memoria: estas pruebas no tocan Firebase.
      FIREBASE_USE_DEFAULT_CREDENTIALS: "true",
      ...extraEnv,
    }),
    { identity },
  );
}

/** Crea un superadministrador en la app compuesta y devuelve la cabecera con la que entra. */
export async function superAdminAuth(
  composed: ReturnType<typeof composeTestApp>,
  db: TestDatabase,
): Promise<string> {
  const email = "root@example.com";
  await composed.createSuperAdmin.execute({
    email,
    password: "una-clave-bastante-larga",
    firstName: "Root",
    lastName: "Admin",
  });
  const root = await db.prisma.user.findUniqueOrThrow({ where: { email } });
  return `Bearer ${identity.tokenFor(root.firebaseUid)}`;
}

/**
 * Registra una cuenta por la API pública (`POST /auth/register` con el token de Firebase) y devuelve la respuesta y
 * la cabecera con la que esa cuenta entra después.
 */
export async function registerAccount(
  composed: ReturnType<typeof composeTestApp>,
  email: string,
): Promise<{ response: request.Response; auth: string | null }> {
  const uid = `uid-${email}`;
  identity.addAccount(uid, email);
  const auth = `Bearer ${identity.tokenFor(uid)}`;
  const response = await request(composed.app)
    .post("/auth/register")
    .set("Authorization", auth)
    .send({ firstName: "Nora", lastName: "Nueva" });
  return { response, auth: response.status === 201 ? auth : null };
}
