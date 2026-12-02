import type { ApiClient } from "@/lib/api/client";
import type { Setting } from "@/lib/api/types";

/** Las rutas de ajustes del backend (docs/list-contract.md): `{ data }` simple, sin paginar. */
export const settingsApi = {
  list: (api: ApiClient, signal?: AbortSignal) =>
    api.request<{ data: Setting[] }>("/settings", { signal }).then((response) => response.data),
  update: (api: ApiClient, key: string, value: unknown) =>
    api
      .request<{ setting: Setting }>(`/settings/${encodeURIComponent(key)}`, {
        method: "PATCH",
        body: { value },
      })
      .then((response) => response.setting),
  /** Quita el valor guardado: el ajuste vuelve a `.env` o al valor por defecto. */
  reset: (api: ApiClient, key: string) =>
    api
      .request<{ setting: Setting }>(`/settings/${encodeURIComponent(key)}`, { method: "DELETE" })
      .then((response) => response.setting),
};
