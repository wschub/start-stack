import { config } from "zod";

// Sin esto, zod prueba si puede crear código con `new Function`. La CSP lo impide, y quedaría anotado como una violación.
config({ jitless: true });

if (typeof document !== "undefined") {
  // El bloqueo de scroll de los diálogos inserta un estilo, y busca aquí el nonce. Es el de la carga de la página: al navegar
  // no cambia, así que no vale el de una petición posterior.
  (globalThis as { __webpack_nonce__?: string | undefined }).__webpack_nonce__ =
    document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
}
