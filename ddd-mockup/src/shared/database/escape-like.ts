/** `contains` de Prisma no escapa los comodines de LIKE: "%" o "_" buscarían todo. Se escapan aquí. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}
