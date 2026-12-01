export type AuthStrategy = "jwt" | "firebase";

/**
 * Las pruebas que traen los patrones crean usuarios como en `jwt` (con `passwordHash`) y escriben su
 * cabecera con el `publicId`. En `firebase` el usuario no tiene contraseña y se identifica por su uid:
 * es la misma adaptación de dos líneas que hace `add module` (ver `testUserSource`).
 */
export function adaptTestFixtures(text: string, auth: AuthStrategy | undefined): string {
  if (auth !== "firebase") return text;
  return (
    text
      // Un usuario por correo: el uid sale del correo para que dos usuarios no choquen en el único.
      .replace(
        /\{ email, passwordHash: "[^"]*",/g,
        '{ email, firebaseUid: `uid-${email}`, authProvider: "password",',
      )
      .replace(/passwordHash: "([^"]*)"/g, 'firebaseUid: "uid-$1", authProvider: "password"')
      .replaceAll("`Bearer access:${user.publicId}`", "`Bearer access:${user.firebaseUid}`")
  );
}
