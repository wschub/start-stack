/** Una comprobación de dependencias (la base de datos, por ejemplo) para `GET /health/ready`. */
export interface ReadinessProbe {
  readonly name: string;
  check(): Promise<void>;
}
