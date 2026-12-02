/** Quita las secuencias ANSI (colores, estilos, movimiento del cursor) de una salida de terminal. */
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

/** Entorno para los hijos de la e2e: sin color, así la salida es la misma con o sin terminal. */
export const PLAIN_OUTPUT_ENV = { NO_COLOR: "1", FORCE_COLOR: "0" } as const;
