import "server-only";
import { createHash } from "node:crypto";

/**
 * Estilos fijos que dos librerías insertan en la página y que no admiten nonce. Se permite ese texto exacto, y ninguno más. Si
 * al actualizarlas cambia, falla `tests/unit/csp.test.ts`, que dice el valor nuevo.
 */
export const LIBRARY_STYLES = {
  sonner: "sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY=",
  "radix-select": "sha256-441zG27rExd4/il+NvIqyL8zFx5XmyNQtE381kSkUJk=",
} as const;

/**
 * Los únicos atributos `style` que lleva el HTML del servidor: el ancho del menú y los controles nativos que Radix oculta. Un
 * atributo no admite nonce. Los que pone React ya en el navegador no pasan por aquí: la CSP no los mira.
 */
export const STYLE_ATTRIBUTES = [
  "--sidebar-width:16rem;--sidebar-width-icon:3rem",
  "pointer-events:none",
  "position:absolute;border:0;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0, 0, 0, 0);white-space:nowrap;word-wrap:normal",
  "position:absolute;pointer-events:none;opacity:0;margin:0;transform:translateX(-100%)",
] as const;

const hashOf = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
// sonner inserta su estilo vacío y lo rellena después: el navegador comprueba las dos veces. Vacío no permite nada.
const EMPTY_STYLE = hashOf("");
const ATTRIBUTE_HASHES = STYLE_ATTRIBUTES.map(hashOf);

interface Options {
  nonce: string;
  /** `next dev` necesita `eval` y estilos en línea para recargar los cambios. */
  development: boolean;
  /** El emulador de Firebase. Solo se usa en desarrollo. */
  emulator?: string | undefined;
}

/** Lo que el navegador puede cargar en una página. Todo lo que no está aquí se bloquea. */
export function contentSecurityPolicy({ nonce, development, emulator }: Options): string {
  const hashes = [EMPTY_STYLE, ...Object.values(LIBRARY_STYLES).map((hash) => `'${hash}'`)];
  const directives: Record<string, string[]> = {
    "default-src": ["'none'"],
    // Los scripts con el nonce de esta petición, y los que carguen ellos.
    "script-src": [
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": development
      ? ["'self'", "'unsafe-inline'"]
      : ["'self'", `'nonce-${nonce}'`, ...hashes],
    // `unsafe-hashes` no abre nada más: hace que los hashes de al lado valgan para atributos.
    ...(development ? {} : { "style-src-attr": ["'unsafe-hashes'", ...ATTRIBUTE_HASHES] }),
    "img-src": ["'self'", "data:"],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      // Lo único a lo que llama el SDK de Firebase para entrar, registrarse y recuperar la contraseña.
      "https://identitytoolkit.googleapis.com",
      ...(development && emulator ? [emulator] : []),
    ],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}
