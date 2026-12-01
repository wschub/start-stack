/**
 * Nombre del proyecto. `start-stack create` sustituye el texto literal de este valor (el nombre de la
 * maqueta) por el del proyecto generado, en todos los archivos de texto: aquí es donde se lee.
 */
export const APP_NAME = "front-mockup";

/** URL base de la API, sin barra final. Sin `VITE_API_URL`, el backend en local. */
export function apiUrl(value: string | undefined = import.meta.env.VITE_API_URL): string {
  const url = value?.trim() || "http://localhost:3000";
  return url.replace(/\/+$/, "");
}
