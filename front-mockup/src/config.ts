/** URL base de la API, sin barra final. Sin `VITE_API_URL`, el backend en local. */
export function apiUrl(value: string | undefined = import.meta.env.VITE_API_URL): string {
  const url = value?.trim() || "http://localhost:3000";
  return url.replace(/\/+$/, "");
}
