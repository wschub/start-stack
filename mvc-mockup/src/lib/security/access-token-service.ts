export interface AccessToken {
  token: string;
  expiresInSeconds: number;
}

export interface AccessTokenService {
  issue(subject: string): Promise<AccessToken>;
  /** `issuedAt` en segundos desde la época: sirve para descartar tokens anteriores a un cambio de contraseña. */
  verify(token: string): Promise<{ subject: string; issuedAt: number }>;
}
