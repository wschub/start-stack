/**
 * Lo que puede leer quien recibe una respuesta con token de acceso: el resto del cuerpo, y el token abierto. Sirve para
 * comprobar que no lleva una palabra. La firma queda fuera: son letras al azar, y a veces forman una («hash», por ejemplo).
 */
export function readableSession(body: { accessToken: string }): string {
  const { accessToken, ...rest } = body;
  const [header = "", claims = ""] = accessToken
    .split(".")
    .map((part) => Buffer.from(part, "base64url").toString());
  return JSON.stringify([rest, header, claims]);
}
